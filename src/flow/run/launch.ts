// Starts one attempt of one node: journals it, then does the work.
import { resolve } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { authorsOf, ignoresModel, levelOf, sameProgram, withoutUnused } from "../catalog/independence.ts"
import { ConnectError } from "../connect/error.ts"
import { describe } from "../waits/look.ts"
import { placeOf } from "../dry/place.ts"
import { journalHooks } from "../gateway/asks.ts"
import { renderTemplate } from "../def/index.ts"
import { convertFile, converts } from "../files/convert/node.ts"
import { runFile } from "../files/run.ts"
import { runSearch } from "../knowledge/run.ts"
import { withArtifacts } from "./artifacts/collect.ts"
import { launchChat } from "../talk/turn.ts"
import type { AgentNode, FlowNode, FlowsConfig, HttpNode, Json, ScriptNode, SubflowNode, ToolNode } from "../types.ts"
import { runAgent } from "./exec/agent.ts"
import { prepareChild } from "./exec/flow.ts"
import { runHttp } from "./exec/http.ts"
import { judgeAppendix, pickRequest } from "./proposals/judge.ts"
import { isPicker, isProposing, variant } from "./proposals/units.ts"
import { humanRequest, NoOptions } from "./exec/human.ts"
import { runRecord } from "./exec/record.ts"
import { fail, messageOf, type Outcome } from "./exec/outcome.ts"
import { runScript } from "./exec/script.ts"
import { runSet } from "./exec/set.ts"
import { runTool } from "./exec/tool.ts"
import { ensureTree, planWorktree, takeChosen } from "./exec/worktree.ts"
import { TERMINAL, unitKey, type Fold, type NodeMeta, type Worktree } from "./fold.ts"
import { retried } from "./items/onward.ts"
import { freeRunId, type Host, type Live, type Position } from "./live.ts"
import { scopeOf, textOf, type Scope } from "./scope.ts"
import { ownsTree } from "../trees/parse.ts"
import { upTo, waitUntil } from "./state/due.ts"

export function finishAttempt(host: Host, live: Live, at: Position, outcome: Outcome) {
  host.emit(live, "attempt_finished", { ...at, ...outcome })
}

/** A command that is not told which session to go on with would start a new one. */
export function resumes(config: FlowsConfig, provider: string): boolean {
  const settings = config.providers[provider]
  return settings?.type !== "command" || [...settings.command, ...(settings.resume_args ?? [])].some((arg) => arg.includes("{session}"))
}

/** Creates the child run of a flow unit. Also used after a crash between `child_started` and the child's journal. */
export function createChild(host: Host, live: Live, node: SubflowNode, at: Position, id: string) {
  const config = host.options.config()
  const prepared = prepareChild(host.options.root, config, node, scopeOf(live.fold, node.id, at.index), host.options.anyRecord, host.options.noPerson || host.options.dry ? "any" : "named")
  if (!prepared.ok) return finishAttempt(host, live, at, fail(prepared.error, prepared.message, false))
  // Not started is not failed: the node gives nothing, as for an item that `when` leaves out.
  if (host.busy(prepared.data.flow, prepared.data.queue, { run: live.id, node: node.id })) return finishAttempt(host, live, at, { status: "succeeded", output: null })
  host.create(id, { ...prepared.data, trigger: "parent", by: live.fold.run.by, title: node.title, parent: { run: live.id, node: node.id, index: at.index }, via: `${live.fold.via ?? live.id}/${node.id}.${at.index ?? ""}@${live.fold.nodes[node.id]!.since ?? 1}` })
}

/** Takes up the run this node called before the retry, at the step where it stopped. False when it has to start as a new one. */
function goOn(host: Host, live: Live, at: Position, held: NonNullable<NodeMeta["onward"]>[string] | undefined, item?: Json): boolean {
  if (!held || !isDeepStrictEqual(item, held.item)) return false
  const child = host.reopen(held.run)
  if (!child || !TERMINAL.has(child.fold.run.status)) return false
  const data = retried({ root: host.options.root, config: host.options.config(), read: (id) => host.lookup(id) }, child.fold.run, { accept: held.accept })
  if ("error" in data) return false
  host.emit(live, "child_started", { ...at, run: held.run, onward: true })
  host.emit(child, "run_retried", data)
  return true
}

/** The worktree of `worktree_of`: the same item when both fan out, else the node's latest. */
export function borrowed(fold: Fold, id: string, index?: number): Worktree | undefined {
  return fold.nodes[id]?.worktrees[unitKey(index)] ?? fold.run.nodes[id]?.worktree
}

export function launch(host: Host, live: Live, declared: FlowNode, index?: number) {
  const { root } = host.options
  const config = host.options.config()
  const meta = live.fold.nodes[declared.id]!
  const state = live.fold.run.nodes[declared.id]!
  let node = declared
  let appendix: string | undefined
  if (isProposing(declared)) {
    if (isPicker(declared, index)) {
      if (declared.proposals.pick === "person") return host.emit(live, "node_waiting", { node: node.id, visit: state.visit, index, request: pickRequest(live.fold, declared, host.now().toISOString()) })
      appendix = judgeAppendix(live.fold, declared)
    }
    node = variant(declared, meta, index!)
  }
  const at: Position = { node: node.id, visit: state.visit, index, attempt: (meta.units[unitKey(index)]?.attempts ?? 0) + 1 }
  const scope = scopeOf(live.fold, node.id, index)
  let worktree: Worktree | undefined
  try {
    worktree = ownsTree(node) ? meta.worktrees[unitKey(index)] ?? newTree(host, live, declared, scope, index) : undefined
  } catch (e) {
    host.emit(live, "attempt_started", { ...at, ...(index === undefined ? {} : { item: meta.items?.[index] }) })
    return finishAttempt(host, live, at, fail("worktree_failed", messageOf(e)))
  }
  if (node.type === "chat") return launchChat(host, live, node, at, scope)
  const model = node.type === "agent" ? node.model ?? config.providers[node.provider]?.model : undefined
  const item = index === undefined ? undefined : meta.items?.[index]
  host.emit(live, "attempt_started", { ...at, model, ...(node.type === "agent" && ignoresModel(config, node.provider) ? { model_unused: true } : {}), worktree, ...(item === undefined ? {} : { item }) })
  const stubbed = host.options.stub?.(node, at, scope)
  if (stubbed) return finishAttempt(host, live, at, stubbed)
  const instead = host.options.dry?.instead(node, scope, placeOf(host, live, at))
  if (instead) return finishAttempt(host, live, at, instead)

  if (node.type === "set") return finishAttempt(host, live, at, runSet(node, scope))
  if (node.type === "wait") {
    try {
      if (node.for) return host.emit(live, "node_waiting", { ...at, awaits: describe(node.for, scope), until: upTo(node, scope, host.now()) })
      return host.emit(live, "node_waiting", { ...at, until: waitUntil(node, scope, host.now().getTime()) })
    } catch (e) {
      return finishAttempt(host, live, at, fail("template_failed", messageOf(e)))
    }
  }
  if (node.type === "human") {
    try {
      return host.emit(live, "node_waiting", { ...at, request: humanRequest(node, scope, host.now().toISOString(), { root, run: live.id }, host.options.config().people) })
    } catch (e) {
      const closed = e instanceof NoOptions
      return finishAttempt(host, live, at, fail(closed ? "no_options" : "template_failed", messageOf(e), closed ? false : undefined))
    }
  }
  if (node.type === "flow") {
    if (goOn(host, live, at, meta.onward?.[unitKey(index)], item)) return
    const id = freeRunId(root, host.now())
    host.emit(live, "child_started", { ...at, run: id })
    try {
      return createChild(host, live, node, at, id)
    } catch (e) {
      return finishAttempt(host, live, at, fail("subflow_failed", messageOf(e)))
    }
  }
  if (node.type === "record") return finishAttempt(host, live, at, runRecord({ root, node, run: live.id, visit: at.visit, since: meta.since, via: live.fold.via, index, scope, now: host.now() }))
  if (node.type === "search") return finishAttempt(host, live, at, runSearch(root, config, node, scope))
  if (node.type === "file") {
    const tree = node.worktree_of === undefined ? undefined : borrowed(live.fold, node.worktree_of, index)
    const job = { root, node, tree, run: live.id, visit: at.visit, since: meta.since, index, scope }
    if (converts(job)) return host.start(live, at, (signal) => convertFile(job, config, signal))
    return finishAttempt(host, live, at, runFile(job))
  }
  if (node.type === "http" || node.type === "tool") return startCall(host, live, node, at)
  startProcess(host, live, node, at, worktree, appendix)
}

/** Proposals of a later visit get trees of their own, started from what was picked before. */
function newTree(host: Host, live: Live, node: FlowNode, scope: Scope, index?: number): Worktree {
  const { root, stub } = host.options
  const { picked } = live.fold.nodes[node.id]!
  const { visit } = live.fold.run.nodes[node.id]!
  const again = isProposing(node) && visit > 1
  const asked = "worktree" in node && node.worktree ? Object.fromEntries(Object.entries(node.worktree).map(([key, value]) => [key, textOf(renderTemplate(value, scope)).trim()])) : undefined
  const tree = planWorktree({ root, config: host.options.config(), run: live.id, node: again ? `${node.id}.v${visit}` : node.id, index, want: asked, pretend: !!stub })
  if (Object.values(live.fold.run.nodes).some((other) => other.id !== node.id && other.status === "running" && other.worktree?.path === tree.path)) throw new Error(`another step of this run is at work on "${tree.branch}"`)
  takeChosen(root, live.id, tree)
  return again && picked ? { ...tree, base: picked.branch } : tree
}

function startCall(host: Host, live: Live, node: HttpNode | ToolNode, at: Position) {
  const { root, killGraceMs } = host.options
  const base = { root, config: host.options.config(), run: live.id, visit: at.visit, index: at.index, scope: scopeOf(live.fold, node.id, at.index), ...(host.options.dry ? { withhold: host.options.dry.withhold(node, placeOf(host, live, at)) } : {}) }
  host.start(live, at, (signal) => {
    const sending = () => {
      if (signal.aborted) throw new ConnectError("aborted", "stopped before anything was sent")
      host.emit(live, "write_sent", { ...at })
    }
    return node.type === "http" ? runHttp({ ...base, node, sending }, signal) : runTool({ ...base, node, sending, killGraceMs: killGraceMs ?? 2000 }, signal)
  })
}

function startProcess(host: Host, live: Live, node: AgentNode | ScriptNode, at: Position, own?: Worktree, appendix?: string) {
  const { root, providers, skillText, killGraceMs } = host.options
  const config = host.options.config()
  const run = live.fold.run
  const scope = scopeOf(live.fold, node.id, at.index)
  const other = node.worktree_of === undefined ? undefined : borrowed(live.fold, node.worktree_of, at.index)
  if (node.worktree_of !== undefined && !other) return finishAttempt(host, live, at, fail("no_worktree", `"${node.worktree_of}" has no worktree yet`, false))
  const tree = own ?? other
  if (tree) {
    try { ensureTree(root, tree) } catch (e) { return finishAttempt(host, live, at, fail("worktree_failed", messageOf(e))) }
  }
  const where = { run: live.id, visit: at.visit, index: at.index, scope }
  const start = (work: (signal: AbortSignal) => Promise<Outcome>) => host.start(live, at, async (signal) => {
    const outcome = await work(signal)
    if (!node.artifacts?.length || outcome.status !== "succeeded" || signal.aborted) return outcome
    const base = tree?.path ?? root
    const folder = node.type === "script" && node.cwd ? resolve(base, textOf(renderTemplate(node.cwd, scope))) : base
    return withArtifacts({ root, ...where, node: node.id, globs: node.artifacts, base, folder }, outcome)
  })
  if (node.type === "script") {
    const job = { root, config, node, ...where, inputs: run.inputs, tree: tree?.path, killGraceMs: killGraceMs ?? 2000, only_write: host.options.dry?.space, stand_in: !!host.options.dry || !!host.options.stub }
    return start((signal) => runScript(job, signal))
  }
  const provider = providers.get(node.provider)
  if (!provider) return finishAttempt(host, live, at, fail("unknown_provider", `no provider "${node.provider}"`, false))
  const goingOn = node.session === "continue" ? live.fold.nodes[node.id]!.sessions[unitKey(at.index)] : undefined
  const before = live.fold.nodes[node.id]!.units[unitKey(at.index)]?.stopped
  // Cut before it said a word: the session of the last visit does not know this task yet, so it is told all of it.
  const stopped = before?.cut && !before.session && goingOn ? undefined : before
  const level = levelOf(node, config)
  const alike = (id: string) => run.def.nodes.some((n) => n.id === id && n.type === "agent" && n.provider === node.provider)
  const job = {
    root, config, node, ...where, attempt: at.attempt, provider, skillText,
    used: () => host.used(), resume: stopped && { doing: stopped.doing, cut: stopped.cut },
    appendix, refusal: (model: string) => host.refusal(live, node, model),
    title: node.title ?? `${run.flow}: ${node.id}`, cwd: tree?.path ?? root, isolated: !!tree,
    session: stopped ? (resumes(config, node.provider) ? stopped.session : undefined) : goingOn,
    others: Object.fromEntries(node.independent_of.map((id) => [id, authorsOf(alike(id) ? withoutUnused(run.nodes[id]) : run.nodes[id], level)])),
    same_program: Object.fromEntries(node.independent_of.filter(alike).map((id) => [id, sameProgram(level, node.provider, id, run.nodes[id], live.fold.nodes[id]?.units ?? {}, config)])),
  }
  start((signal) => runAgent({ ...job, journal: journalHooks(host, live, at, signal) }, signal))
}
