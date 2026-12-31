// Runs one case on the real engine: agents answer through a test provider, people through `decide`,
// scripts and subflows through the engine's stub hook. Time is moved by hand.
import { loadConfig } from "../def/index.ts"
import { loadKinds } from "../records/kinds.ts"
import { listRecords } from "../records/store.ts"
import { didYouMean } from "../def/check.ts"
import { makerOf } from "../catalog/families.ts"
import { createRecord } from "../records/write.ts"
import { isBlank } from "../records/fields.ts"
import { messageOf } from "../run/exec/outcome.ts"
import { Engine, readEvents } from "../run/index.ts"
import { hydrate } from "../run/journal.ts"
import type { EngineOptions } from "../run/index.ts"
import type { AgentProvider, FlowDef, FlowEvent, FlowRecord, FlowsConfig, RunState } from "../types.ts"
import { namedBy } from "../talk/node.ts"
import { chatOf } from "../talk/transcript.ts"
import { nodeAt, type Case } from "./file.ts"
import { createFollower, stepsOf } from "./follow.ts"
import { scratches } from "./scratch.ts"
import { defaultChoice, pick } from "./steps.ts"
import { scripted, testProvider, type Look } from "./stub.ts"

const MAX_STARTS = 300
/** With `follow`: a chain ends after eight starts for one record, and may go through many records. */
const MAX_CHAIN_STARTS = 1500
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
  done: (root: string, run: RunState, events: FlowEvent[]) => void | Promise<void>
  timeoutMs: number
}

export type CaseRun = {
  run?: RunState
  /** Node starts of the top run, in order. */
  path: { node: string; visit: number }[]
  taken: string[]
  /** With `follow`: every run the case started, in order, the called ones left out. */
  runs?: { flow: string; run: RunState; path: CaseRun["path"] }[]
  /** The records of the kinds `expect.records` names, as the run left them. */
  records?: Record<string, FlowRecord[]>
  /** Why the case could not be judged by `expect`. */
  trouble?: string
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
  const followed = [...new Set([flow, ...test.follow ?? []])]
  const given = [{ flow, nodes: test.nodes }, ...Object.entries(test.flows ?? {}).flatMap(([name, sets]) => sets.map((nodes) => ({ flow: name, nodes })))]
  const whole = given.some(({ flow: name, nodes }) => Object.entries(nodes).some(([key, steps]) => steps.some((s) => s.kind === "run") && nodeAt(flows, flows.get(name)!, key)?.type !== "record"))
  const branch = config.base_branch ?? "main"
  const pool = shared ?? scratches(project, branch)
  const space = pool.open(whole, whole || followed.some((name) => usesGit(flows, name)))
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
  let top = TOP
  let chain: ReturnType<typeof createFollower> | undefined
  const runs = new Set<string>()
  const look: Look = (id, node) => {
    runs.add(id)
    const run = engine.get(id)
    const found = run?.def.nodes.find((n) => n.id === node)
    if (!run || !found) return
    let key = node
    let first = id
    for (let up = run.parent; up; up = engine.get(up.run)?.parent) {
      key = `${up.node}.${key}`
      first = up.run
    }
    return { key, node: found, steps: stepsOf(test, flow, chain?.started ?? [], first) }
  }
  const most = test.follow ? MAX_CHAIN_STARTS : MAX_STARTS
  const count = () => {
    if (++starts <= most) return
    trouble = `the case did not end after ${most} node starts: a loop never leaves. Give a node in it a step that ends it`
    throw new Error(trouble)
  }
  const answer = scripted(look, !!test.records || !!test.expect.records || !!test.follow, flows, count, root, settings)
  const asking = new Set<string>()
  const real = live?.providers(root)
  const provider = (name: string): AgentProvider => {
    const fake = testProvider(name, look, flows)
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
    anyRecord: !test.records && !test.follow,
    noPerson: true,
  }
  engine = new Engine(options)

  /** A real script in progress, for which time must pass as it does. */
  const working = () => asking.size > 0 || (whole && [...runs].some((id) => Object.values(engine.get(id)?.nodes ?? {}).some((n) =>
    n.status === "running" && engine.get(id)!.def.nodes.find((d) => d.id === n.id)!.type === "script")))

  const limit = live?.timeoutMs ?? MAX_REAL_MS
  const settle = async (deadline: number) => {
    let quiet = false
    void engine.idle(test.follow ? undefined : top).then(() => { quiet = true })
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
    if (test.follow) {
      chain = createFollower(root, settings(), engine, followed, options.now!)
      top = chain.firstId()
    }
    if (test.change) {
      const { kind, id, values: { body, ...fields } } = test.change
      const changed = await engine.apply({ type: "record", action: id === undefined ? "create" : "update", kind, id, fields, ...(typeof body === "string" ? { body } : {}) })
      if (!changed.ok) return { path: [], taken: [], trouble: `change: ${changed.message}` }
    } else {
      // Before the start: the steps of the run are looked up by it.
      chain?.started.push({ flow, run: top })
      const started = await engine.apply({ type: "start", flow, inputs: test.inputs, run: top })
      if (!started.ok) return { path: [], taken: [], trouble: `the run did not start: ${started.message}` }
    }
    const deadline = Date.now() + limit
    while (!trouble) {
      await settle(deadline)
      // A question can stand for days: what is to start starts before it is answered.
      if (!trouble && await chain?.look()) continue
      if (chain?.lost.length) trouble ??= chain.lost[0]
      const need = engine.needs()[0]
      if (!need || trouble) break
      if (need.request.kind !== "human") {
        trouble = `"${need.node}" was interrupted`
        break
      }
      const { key, node, steps } = look(need.run, need.node)!
      const visit = engine.get(need.run)!.nodes[need.node]!.visit
      const step = pick(steps[key], visit)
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
    if (test.change) {
      const first = chain!.started.find((one) => one.flow === flow)
      if (!first) return { path: [], taken: [], trouble: trouble ?? `the change of the ${test.change.kind} started no run of ${flow}: none of its triggers was for it` }
      top = first.run
    }
    const events = readEvents(root, top)
    for (const id of new Set([top, ...runs])) {
      for (const event of readEvents(root, id)) {
        const error = event.type === "attempt_finished" ? (event.data.error as { code: string; message: string } | undefined) : undefined
        if (error && BROKEN.has(error.code)) trouble ??= `"${event.data.node as string}" is broken: ${error.message}`
      }
    }
    const pathOf = (list: FlowEvent[]) => list.filter((e) => e.type === "node_started").map((e) => ({ node: e.data.node as string, visit: e.data.visit as number }))
    const path = pathOf(events)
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
    await live?.done(root, engine.get(top)!, events.map((event) => hydrate(root, top, event)))
    return {
      run: engine.get(top), path, taken, records: left, trouble,
      ...(chain ? { runs: chain.started.map((one) => ({ flow: one.flow, run: engine.get(one.run)!, path: pathOf(readEvents(root, one.run)) })) } : {}),
    }
  } catch (e) {
    return { path: [], taken: [], trouble: trouble ?? messageOf(e) }
  } finally {
    await engine.close()
    remove()
  }
}
