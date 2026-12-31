// Runs one case on the real engine: agents answer through a test provider, people through `decide`,
// scripts and subflows through the engine's stub hook. Time is moved by hand.
import { loadConfig, renderTemplate } from "../def/index.ts"
import { standInSecrets } from "../connect/secrets.ts"
import { renderSecret } from "../connect/template.ts"
import { loadKinds } from "../records/kinds.ts"
import { listRecords } from "../records/store.ts"
import { didYouMean } from "../def/check.ts"
import { renderFile } from "../files/run.ts"
import { makerOf } from "../catalog/families.ts"
import { createRecord } from "../records/write.ts"
import { isBlank } from "../records/fields.ts"
import { prepareChild } from "../run/exec/flow.ts"
import { renderValues } from "../run/exec/record.ts"
import { fail, messageOf, type Outcome } from "../run/exec/outcome.ts"
import { prepare } from "../run/exec/http.ts"
import { toolArguments } from "../run/exec/tool.ts"
import { Engine, readEvents } from "../run/index.ts"
import { hydrate } from "../run/journal.ts"
import type { EngineOptions } from "../run/index.ts"
import { textOf, type Scope } from "../run/scope.ts"
import { ProviderError, type AgentProvider, type AgentRequest, type FlowDef, type FlowEvent, type FlowNode, type FlowRecord, type FlowsConfig, type HttpNode, type RunState, type ScriptNode, type ToolNode } from "../types.ts"
import { namedBy } from "../talk/node.ts"
import { JUDGE_HEADING } from "../run/proposals/judge.ts"
import { chatOf } from "../talk/transcript.ts"
import { nodeAt, type Case, type Step } from "./file.ts"
import { scratches } from "./scratch.ts"
import { defaultChoice, defaultOutput, pick } from "./steps.ts"

const MAX_STARTS = 300
const MAX_REAL_MS = 60_000
const TOP = "r-test"
/** Failures that mean the flow itself is broken, even when an edge handles them. */
const BROKEN = new Set(["prompt_failed", "script_setup", "template_failed", "engine_error", "invalid_inputs", "unknown_flow"])

/** For `openflow eval`: some attempts ask real models, and everything else answers as in a test. */
export type Live = {
  /** The providers of the scratch project at `root`. */
  providers: (root: string) => Map<string, AgentProvider>
  asks: (key: string, node: string, visit: number) => boolean
  /** Called before the scratch project is removed. */
  done: (root: string, run: RunState, events: FlowEvent[]) => void
  timeoutMs: number
}

export type CaseRun = {
  run?: RunState
  /** Node starts of the top run, in order. */
  path: { node: string; visit: number }[]
  taken: string[]
  /** The records of the kinds `expect.records` names, as the run left them. */
  records?: Record<string, FlowRecord[]>
  /** Why the case could not be judged by `expect`. */
  trouble?: string
}

function renderScript(config: FlowsConfig, node: ScriptNode, scope: Scope) {
  const render = (value: string) => textOf(renderTemplate(value, scope))
  if (node.run !== undefined) renderTemplate(node.run, scope, { shell: true })
  renderSecret(node.env, scope, standInSecrets(config))
  for (const value of [...node.args, node.stdin ?? "", node.cwd ?? ""]) render(value)
}

function renderCall(root: string, config: FlowsConfig, node: HttpNode | ToolNode, scope: Scope) {
  if (node.type === "tool") return void toolArguments(node, scope)
  prepare({ root, config, node, scope }, standInSecrets(config))
}

type Look = (run: string, node: string) => { key: string; node: FlowNode } | undefined

function scripted(look: Look, steps: Case["nodes"], live: boolean, flows: Map<string, FlowDef>, starts: () => void, root: string, config: () => FlowsConfig) {
  return (node: FlowNode, visit: number, scope: Scope): Outcome | undefined => {
    starts()
    const found = look((scope.run as { id: string }).id, node.id)
    const step = pick(steps[found?.key ?? node.id], visit)
    if (node.type === "agent" || node.type === "chat" || node.type === "human" || (node.type === "wait" && !node.for)) return
    try {
      if (node.type === "script") {
        if (node.worktree_of !== undefined && !(scope.nodes as Record<string, { worktree: unknown }>)[node.worktree_of]?.worktree) {
          return fail("no_worktree", `"${node.worktree_of}" has no worktree yet`, false)
        }
        if (step?.kind === "run") return
        renderScript(config(), node, scope)
      } else if (node.type === "http" || node.type === "tool") {
        // Nothing is sent and no secret is needed: only what would be sent is rendered.
        renderCall(root, config(), node, scope)
      } else if (node.type === "record") {
        // For real it reads and writes the records of the scratch copy, never those of the project.
        if (step ? step.kind === "run" : live) return
        renderValues(node, scope)
      } else if (node.type === "search") {
        // For real it searches the copy of the project that `{run: true}` makes.
        if (step?.kind === "run") return
        renderTemplate(node.query, scope)
      } else if (node.type === "file") {
        // For real it works in the copy of the project that `{run: true}` makes.
        if (step?.kind === "run") return
        // The format, and so the default answer, goes by the name as rendered.
        const { path, to } = renderFile(node, scope)
        return stubbed({ ...node, path, to }, step, flows)
      } else if (node.type === "flow") {
        // The inputs of a subflow are checked even when the child does not run.
        const prepared = prepareChild(root, config(), node, scope, !live, "any")
        if (!prepared.ok) return fail(prepared.error, prepared.message, false)
      }
    } catch (e) {
      return fail("script_setup", messageOf(e), false)
    }
    if (node.type === "set" && !step) return
    if (node.type === "flow" && step?.kind === "run") return
    return stubbed(node, step, flows)
  }
}

function stubbed(node: FlowNode, step: Step | undefined, flows: Map<string, FlowDef>): Outcome {
  if (step?.kind === "fail") {
    const exit = typeof step.code === "number" ? step.code : 1
    if (node.type !== "script") return fail(String(step.code ?? "fakefailure"), step.message)
    const code = typeof step.code === "string" ? step.code : "exit_code"
    const output = { stdout: "", stderr: step.message, exit_code: exit }
    return { ...fail(code, step.message ? `exit code ${exit}: ${step.message}` : `exit code ${exit}`), output, exit_code: exit }
  }
  let output = step?.kind === "output" ? step.output : defaultOutput(node, flows)
  if (node.type === "http") output = { ...(defaultOutput(node, flows) as object), ...(output as object) }
  const text = node.type === "script" && node.output_as !== "json"
  if (text) output = { stdout: "", stderr: "", exit_code: 0, ...(output as object) }
  return { status: "succeeded", output, ...(node.type === "script" ? { exit_code: 0 } : {}) }
}

function testProvider(name: string, look: Look, steps: Case["nodes"], flows: Map<string, FlowDef>): AgentProvider {
  return {
    name,
    stub: true,
    async run(request: AgentRequest) {
      const { key, node } = look(request.run, request.node)!
      const step = pick(steps[key], request.visit)
      if (step?.kind === "fail") throw new ProviderError(String(step.code ?? "fakefailure"), step.message)
      // A conversation: a reply is words; only the request for the result carries the output contract.
      if (node.type === "chat" && !(node.output && request.prompt.includes("## Output"))) {
        return { text: `test reply of ${node.id}`, session: `s-${request.node}`, model: request.model }
      }
      // The judge of proposals takes the first it is shown.
      const first = node.type === "agent" && node.proposals && request.prompt.includes(JUDGE_HEADING) ? /### Proposal ([A-H])/.exec(request.prompt)?.[1] : undefined
      if (first) return { text: JSON.stringify({ pick: first, why: "picked by the test" }), session: `s-${request.node}`, model: request.model }
      const given = step?.kind === "output" || (step?.kind === "chat" && step.output !== undefined) ? step.output : undefined
      const output = given ?? defaultOutput(node, flows)
      const reply = node.type === "agent" && !node.output ? (output as { text: string }).text : JSON.stringify(output)
      return { text: reply, session: `s-${request.node}`, model: request.model }
    },
  }
}

/** Whether a node of the flow, or of one it calls, asks git for something. */
function usesGit(flows: Map<string, FlowDef>, flow: string, seen = new Set<string>()): boolean {
  if (seen.has(flow)) return false
  seen.add(flow)
  return !!flows.get(flow)?.nodes.some((node) =>
    ("isolation" in node && node.isolation === "worktree") || ("worktree_of" in node && node.worktree_of !== undefined) ||
    ("access" in node && node.access === "read") || (node.type === "flow" && usesGit(flows, node.flow, seen)))
}

/**
 * No model is asked, so the names flows use (`builder`, `reviewer`) each stand for a maker of their own:
 * a case is not about which models this project can reach.
 */
function standIns(config: FlowsConfig, flows: Map<string, FlowDef>): Pick<FlowsConfig, "models" | "families"> {
  const used = [...flows.values()].flatMap((def) => def.nodes.flatMap((node) => (node.type === "agent" || node.type === "chat" ? namedBy(node).filter((model) => !makerOf(model, config) && !model.includes("/")) : [])))
  const names = [...new Set([...Object.keys(config.models ?? {}), ...used])]
  return {
    models: Object.fromEntries(names.map((name) => [name, [`openflow-test/${name}/`]])),
    families: [...names.map((name) => ({ contains: `openflow-test/${name}/`, family: `test-${name}` })), ...config.families],
  }
}

/** Ids follow the order of the file, from 1. */
function seed(root: string, test: Case) {
  if (!test.records) return
  const writer = { root, kinds: loadKinds(root), by: "test", now: new Date(test.now ?? Date.now()) }
  for (const { kind, values: { body, ...fields } } of test.records) createRecord(writer, kind, { fields, ...(typeof body === "string" ? { body } : {}) })
}

export async function runCase(project: string, flow: string, test: Case, flows: Map<string, FlowDef>, shared?: ReturnType<typeof scratches>, live?: Live): Promise<CaseRun> {
  const config = loadConfig(project).config
  // A record node runs on the copy of .flows/; only a script or a subflow needs the files of the project.
  const whole = Object.entries(test.nodes).some(([key, steps]) => steps.some((s) => s.kind === "run") && nodeAt(flows, flows.get(flow)!, key)?.type !== "record")
  const branch = config.base_branch ?? "main"
  const pool = shared ?? scratches(project, branch)
  const space = pool.open(whole, whole || usesGit(flows, flow))
  const remove = () => { space.remove(); if (!shared) pool.close() }
  const { root } = space
  const settings = (): FlowsConfig => {
    const now = loadConfig(root).config
    // Real calls are held under the caps of the project by the evaluation, not by this throwaway engine.
    return { ...now, ...(live ? { limits: undefined } : standIns(now, flows)), worktrees_dir: undefined, base_branch: whole ? config.base_branch : branch }
  }

  try { seed(root, test) } catch (e) {
    remove()
    return { path: [], taken: [], trouble: `records: ${messageOf(e)}` }
  }

  let engine: Engine
  let skew = test.now === undefined ? 0 : test.now - Date.now()
  let starts = 0
  let trouble: string | undefined
  let timer: { at: number; fn: () => void } | undefined
  const runs = new Set<string>([TOP])
  const look: Look = (id, node) => {
    runs.add(id)
    const run = engine.get(id)
    const found = run?.def.nodes.find((n) => n.id === node)
    if (!run || !found) return
    let key = node
    for (let up = run.parent; up; up = engine.get(up.run)?.parent) key = `${up.node}.${key}`
    return { key, node: found }
  }
  const count = () => {
    if (++starts <= MAX_STARTS) return
    trouble = `the case did not end after ${MAX_STARTS} node starts: a loop never leaves. Give a node in it a step that ends it`
    throw new Error(trouble)
  }
  const answer = scripted(look, test.nodes, !!test.records || !!test.expect.records, flows, count, root, settings)
  const asking = new Set<string>()
  const real = live?.providers(root)
  const provider = (name: string): AgentProvider => {
    const fake = testProvider(name, look, test.nodes, flows)
    if (!live) return fake
    return {
      name,
      async run(request, onEvent, signal) {
        const { key } = look(request.run, request.node)!
        if (!live.asks(key, request.node, request.visit)) return fake.run(request, onEvent, signal)
        asking.add(`${request.run}/${request.node}`)
        try { return await real!.get(name)!.run(request, onEvent, signal) } finally { asking.delete(`${request.run}/${request.node}`) }
      },
    }
  }
  const options: EngineOptions = {
    root,
    config: settings,
    providers: new Map(Object.keys(config.providers).map((name) => [name, provider(name)])),
    now: () => new Date(Date.now() + skew),
    setTimer: (fn, ms) => (timer = { at: Date.now() + skew + ms, fn }),
    clearTimer: (handle) => { if (handle === timer) timer = undefined },
    killGraceMs: 200,
    stub: (node, at, scope) => answer(node, at.visit, scope),
    holdDue: true,
    anyRecord: !test.records,
    noPerson: true,
  }
  engine = new Engine(options)

  /** A real script in progress, for which time must pass as it does. */
  const working = () => asking.size > 0 || (whole && [...runs].some((id) => Object.values(engine.get(id)?.nodes ?? {}).some((n) =>
    n.status === "running" && engine.get(id)!.def.nodes.find((d) => d.id === n.id)!.type === "script")))

  const limit = live?.timeoutMs ?? MAX_REAL_MS
  const settle = async (deadline: number) => {
    let quiet = false
    void engine.idle(TOP).then(() => { quiet = true })
    while (!quiet) {
      await new Promise((r) => setImmediate(r))
      if (quiet) break
      if (Date.now() > deadline) return void (trouble ??= `the case did not end within ${limit / 1000}s of real time`)
      const busy = working()
      if (timer && (!busy || Date.now() + skew >= timer.at)) {
        skew += Math.max(0, timer.at - Date.now() - skew)
        const { fn } = timer
        timer = undefined
        fn()
      } else if (busy) await new Promise((r) => setTimeout(r, 10))
    }
  }

  try {
    await engine.open()
    const started = await engine.apply({ type: "start", flow, inputs: test.inputs, run: TOP })
    if (!started.ok) return { path: [], taken: [], trouble: `the run did not start: ${started.message}` }
    const deadline = Date.now() + limit
    while (!trouble) {
      await settle(deadline)
      const need = engine.needs()[0]
      if (!need || trouble) break
      if (need.request.kind !== "human") {
        trouble = `"${need.node}" was interrupted`
        break
      }
      const { key, node } = look(need.run, need.node)!
      const visit = engine.get(need.run)!.nodes[need.node]!.visit
      const step = pick(test.nodes[key], visit)
      if (need.request.chat && step?.kind === "chat") {
        const chat = chatOf(engine.get(need.run)!.nodes[need.node]!, need.index)
        const next = step.says[chat?.messages.filter((m) => m.by === "person").length ?? 0]
        if (next !== undefined) {
          count()
          const sent = await engine.apply({ type: "say", run: need.run, node: need.node, index: need.index, text: next })
          if (!sent.ok) trouble = `cannot say in "${key}": ${sent.message}`
          continue
        }
      }
      if (need.request.chat?.error) {
        trouble = `"${key}" is broken: ${need.request.chat.error}`
        break
      }
      const given = step?.kind === "choice" || step?.kind === "chat" ? step : undefined
      let choice = given?.choice ?? defaultChoice(need.request)
      count()
      let by: string | undefined
      let note = given?.note
      if (step?.kind === "due") {
        const { due, on_due } = need.request
        if (!due || !on_due) {
          trouble = `"${key}" has no due date in this case, so it cannot pass`
          break
        }
        skew = Math.max(skew, Date.parse(due) - Date.now())
        choice = on_due
        by = "due"
        note = "the due date passed"
      }
      const decided = await engine.apply({ type: "decide", run: need.run, node: need.node, index: need.index, choice, note, fields: step?.kind === "choice" ? step.fields : undefined, by })
      if (!decided.ok) trouble = `cannot answer "${key}": ${decided.message}${given ? "" : " (give it a step with choice and fields)"}`
    }
    const events = readEvents(root, TOP)
    for (const id of runs) {
      for (const event of readEvents(root, id)) {
        const error = event.type === "attempt_finished" ? (event.data.error as { code: string; message: string } | undefined) : undefined
        if (error && BROKEN.has(error.code)) trouble ??= `"${event.data.node as string}" is broken: ${error.message}`
      }
    }
    const path = events.filter((e) => e.type === "node_started").map((e) => ({ node: e.data.node as string, visit: e.data.visit as number }))
    const taken = events.filter((e) => e.type === "edges_resolved")
      .flatMap((e) => Object.entries(e.data.edges as Record<string, string>).filter(([, s]) => s === "taken").map(([id]) => id))
    const left: CaseRun["records"] = {}
    const kinds = loadKinds(root)
    for (const [kind, wanted] of Object.entries(test.expect.records ?? {})) {
      const def = kinds.find((k) => k.name === kind)?.def
      if (!def) {
        trouble ??= `expect.records: there is no valid kind "${kind}" in .flows/kinds/`
        continue
      }
      const names = ["id", "title", "status", "body", ...Object.keys(def.fields)]
      const unknown = wanted.flatMap(Object.keys).find((name) => !names.includes(name))
      if (unknown) trouble ??= `expect.records.${kind}: the kind has no field "${unknown}"${didYouMean(unknown, names)}`
      // `''` expects an empty field, as it writes one.
      for (const entry of wanted) for (const name of Object.keys(entry)) if (isBlank(Object.hasOwn(def.fields, name) ? def.fields[name] : undefined, entry[name])) entry[name] = null
      left[kind] = listRecords(root, kind, kinds).records
    }
    live?.done(root, engine.get(TOP)!, events.map((event) => hydrate(root, TOP, event)))
    return { run: engine.get(TOP), path, taken, records: left, trouble }
  } catch (e) {
    return { path: [], taken: [], trouble: trouble ?? messageOf(e) }
  } finally {
    await engine.close()
    remove()
  }
}
