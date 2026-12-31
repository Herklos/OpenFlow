// State is a pure fold of the journal. RunState is what others see; `Fold.nodes` is the scheduler's bookkeeping.
import { pickProposal } from "./proposals/fold.ts"
import { foldChat, restartChats, stopReplies } from "../talk/transcript.ts"
import { remember, restore, type Previous } from "./items/remember.ts"
import { foldCalled, foldUsage } from "./state/cost.ts"
import { derive } from "./state/derive.ts"
import { foldHeld } from "./state/held.ts"
import { foldCut, foldStopped } from "./state/stopped.ts"
import type { Artifact, Attempt, Awaits, FlowDef, FlowEvent, Held, HumanRequest, Json, NodeError, NodeState, RunState, Tree, Usage } from "../types.ts"
import { withApprovals, type Approval } from "../people/may.ts"

export type Worktree = Tree

export type Unit = {
  index?: number
  /** `interrupted`: the host died under it. `approved`: a person asked to run it again. */
  state: "running" | "done" | "failed" | "interrupted" | "approved"
  attempts: number
  failures: number
  attempt?: Attempt
  started_at?: string
  ended_at?: string
  output?: Json
  error?: NodeError
  request?: HumanRequest
  /** With a `tool` request: when it was asked, and how long this attempt has waited for such answers. */
  asked_at?: string
  waited?: number
  until?: string
  awaits?: Awaits
  child?: string
  childWaiting?: boolean
  /** This attempt let a write leave: it is never made again without a person or a new run. */
  sent?: boolean; /** Its last attempt ran on a command without `{model}`. A kept item carries this along, though not its attempt. */ model_unused?: true
  artifacts?: Artifact[]
  /** The reminder of its question went out. */
  reminded?: boolean
  /** A cap or (`cut`) the end of the host stopped the last attempt: the next one goes on in its session. `cuts`: how often in a row the host ended under it. */
  stopped?: { session?: string; doing?: string; cut?: true }; cuts?: number
}

export type NodeMeta = {
  active: boolean
  units: Record<string, Unit>
  items?: Json[]
  /** Set when the node could not be expanded; it fails without running. */
  invalid?: NodeError
  sessions: Record<string, string>
  worktrees: Record<string, Worktree>
  /** for_each with `needs`: for each item, the indices it waits for. */
  needs?: number[][]
  /** for_each with `when`: the indices it skips. */
  off?: number[]
  /** After a retry: the items of the last visit, until the node starts again. */
  previous?: Previous
  /** When the node started: what `now()` and `today()` read. */
  now?: string
  /** for_each with `once`: the kept key of each item. */
  once?: string[]
  /** The first visit since a loop sent the work back: what earlier visits created is not taken over. */
  since?: number
  /** After a retry that accepts it: the answer that was refused since files changed meanwhile. */
  accepted?: Json
  /** After a retry: the called runs to take up where they stopped, by the key of the item that called them. */
  onward?: Record<string, { run: string; item?: Json; accept?: true }>
  /** Proposals: `order[0]` is the unit that is `A`. */
  order?: number[]
  /** The worktree of the proposal the last visit picked: the next visit starts from its branch. */
  picked?: Worktree
  /** The last `node_held` since an attempt started, and every reason this visit has given. */
  held?: Held
  told?: string[]
  /** Dollars its attempts and the runs it called have used, in every visit. */
  cost?: number
}

export type Fold = {
  run: RunState
  /** In a subflow: the calls that led to it, which a rerun of the parent keeps. */
  via?: string
  nodes: Record<string, NodeMeta>
  /** Nodes that must start regardless of their incoming edges (loop targets and retries). */
  forced: string[]
  started: boolean
  paused: boolean
  exhausted?: string
  /** Every child run ever started, earlier visits included. */
  children: string[]
  /** What each run it called had used when it ended. */
  called: Record<string, Usage>
  /** What the run and its children had used at the last resume: the budget counts from there. */
  baseline: Usage
  /** What daily caps had counted when a person resumed, per level, and the models let through. */
  day?: { day: string; cost?: number; at?: Record<string, number>; allow?: string[] }
  pausedAt?: string
  /** Set while a daily cap holds the run. */
  dayPause?: { since: string; level: string; model?: string }
  /** The time of the last event. */
  at: string
  /** `state.<key>` as it was when the run first started. */
  state?: Record<string, Json>
}

export const TERMINAL = new Set(["succeeded", "failed", "cancelled"])
export const unitKey = (index?: number) => (index === undefined ? "" : String(index))

const freshNode = (id: string): NodeState => ({ id, status: "pending", visit: 0, attempts: [], children: [] })
const freshMeta = (): NodeMeta => ({ active: false, units: {}, sessions: {}, worktrees: {} })

export function createFold(first: FlowEvent, id: string): Fold {
  const d = first.data as { flow: string; def: FlowDef; inputs: Record<string, Json>; trigger?: RunState["trigger"]; title?: string; parent?: RunState["parent"]; cause?: RunState["cause"]; id?: string; queue?: RunState["queue"]; by?: string; forgotten?: object }
  const run: RunState = {
    id: d.id ?? id, flow: d.flow, title: d.title, status: "queued", def: d.def, inputs: d.inputs ?? {}, parent: d.parent,
    trigger: d.trigger ?? "manual", nodes: {}, edges: {}, usage: {}, created_at: first.ts, seq: first.seq,
  }
  Object.assign(run, d.cause && { cause: d.cause }, d.queue && { queue: d.queue }, d.by && { by: d.by }, d.forgotten && { forgotten: true })
  const fold: Fold = { run, ...((d as { via?: string }).via ? { via: (d as { via?: string }).via } : {}), nodes: {}, forced: [], started: false, paused: false, children: [], called: {}, baseline: {}, at: first.ts }
  for (const node of d.def.nodes) {
    run.nodes[node.id] = freshNode(node.id)
    fold.nodes[node.id] = freshMeta()
  }
  for (const edge of d.def.edges) run.edges[edge.id] = { status: "pending", loops: 0 }
  return fold
}

export function foldAll(events: FlowEvent[], id = ""): Fold | undefined {
  const first = events[0]
  if (!first || first.type !== "run_created") return
  const fold = createFold(first, id)
  for (const event of events.slice(1)) applyEvent(fold, event)
  return fold
}

export function foldRun(events: FlowEvent[]): RunState {
  const { run } = foldAll(events) ?? {}
  if (!run) throw new Error("a journal starts with run_created")
  return run
}

function endAttempt(unit: Unit, status: Attempt["status"], ts: string, error?: NodeError) {
  if (!unit.attempt || unit.attempt.status !== "running") return
  unit.attempt.status = status
  unit.attempt.ended_at = ts
  if (error) unit.attempt.error = error
}

function settle(unit: Unit, ok: boolean, ts: string, output?: Json, error?: NodeError) {
  unit.state = ok ? "done" : "failed"
  if (!ok) unit.failures++
  unit.output = output ?? null
  unit.error = ok ? undefined : error
  unit.ended_at = ts
  unit.request = undefined
  unit.until = undefined
  unit.awaits = undefined
  unit.childWaiting = false
  endAttempt(unit, ok ? "succeeded" : "failed", ts, unit.error)
}

function resetNodes(fold: Fold, ids: string[], ts: string) {
  for (const id of ids) {
    const node = fold.run.nodes[id]
    const meta = fold.nodes[id]
    if (!node || !meta) continue
    for (const unit of Object.values(meta.units)) endAttempt(unit, "cancelled", ts)
    meta.active = false
    meta.units = {}
    node.status = "pending"
    node.request = undefined
    stopReplies(node)
    node.items = undefined
    node.ended_at = undefined
    for (const edge of fold.run.def.edges) {
      if (edge.from === id) fold.run.edges[edge.id]!.status = "pending"
    }
  }
}

export function applyEvent(fold: Fold, event: FlowEvent) {
  const run = fold.run
  const ts = event.ts
  const d = event.data as any
  const node: NodeState | undefined = typeof d.node === "string" ? run.nodes[d.node] : undefined
  const meta: NodeMeta | undefined = node ? fold.nodes[node.id] : undefined
  let unit: Unit | undefined = meta?.units[unitKey(d.index)]
  const current = !!node && node.visit === d.visit && !!meta?.active
  run.seq = event.seq
  fold.at = ts
  if (event.type === "run_held") {
    if (d.by) run.waits_for = d.by
    else run.held = { why: d.why, for: d.for, since: ts }
  } else if (event.type === "run_started" || event.type === "run_finished" || event.type === "run_retried") {
    delete run.waits_for
    delete run.held
  }
  if (event.type === "run_started") {
    fold.state ??= d.state ?? {}
    fold.started = true
    run.started_at = ts
  } else if (event.type === "run_paused") {
    fold.paused = true
    fold.pausedAt = ts
    fold.dayPause = d.day
    // Journals before 0.15 give no reason: their state keeps no `pause`.
    if (d.reason) run.pause = { reason: d.reason, ...(d.message ? { message: d.message } : {}), ...(d.providers ? { providers: d.providers } : {}) }
  } else if (event.type === "run_resumed") {
    fold.paused = false
    fold.dayPause = undefined
    delete run.pause
    if (d.spent) fold.baseline = d.spent
    if (d.day) fold.day = d.day
  }
  else if (event.type === "run_finished") {
    run.status = d.status
    run.outputs = d.outputs
    run.error = d.error
    if (d.note) run.note = d.note
    run.ended_at = ts
    delete run.pause
    fold.forced = []
    for (const [id, m] of Object.entries(fold.nodes)) {
      for (const u of Object.values(m.units)) endAttempt(u, "cancelled", ts)
      if (!m.active) continue
      m.active = false
      run.nodes[id]!.status = "cancelled"
      run.nodes[id]!.request = undefined
      stopReplies(run.nodes[id]!)
      run.nodes[id]!.ended_at = ts
    }
  } else if (event.type === "run_retried") {
    run.status = "queued"
    run.outputs = undefined
    run.error = undefined
    delete run.note
    run.ended_at = undefined
    run.first_started_at ??= run.started_at
    run.started_at = undefined
    fold.started = false
    fold.paused = false
    fold.dayPause = undefined
    delete run.pause
    fold.exhausted = undefined
    for (const id of d.reset as string[]) {
      const m = fold.nodes[id]
      if (!m) continue
      if (d.all) delete m.previous
      else remember(m, run.nodes[id]!.visit, run.nodes[id]!.children)
    }
    for (const id of d.reset as string[]) {
      const m = fold.nodes[id], runs = d.onward?.[id] as Record<string, string> | undefined
      if (m) m.onward = runs && Object.fromEntries(Object.entries(runs).map(([key, child]) => [key, { run: child, ...(key ? { item: m.items?.[Number(key)] } : {}), ...(d.accept === id ? { accept: true } : {}) }]))
      if (m && d.accept === id && !runs) m.accepted = m.units[""]?.output
    }
    resetNodes(fold, d.reset, ts)
    for (const edge of run.def.edges) if (d.reset.includes(edge.from)) run.edges[edge.id]!.loops = 0
    fold.forced = [...d.forced]
  } else if (event.type === "node_started" && node && meta) {
    node.visit = d.visit
    node.status = "running"
    node.started_at = ts
    node.ended_at = undefined
    node.error = undefined
    node.children = []
    node.request = undefined
    meta.active = true
    meta.units = {}
    meta.invalid = d.invalid
    meta.items = Array.isArray(d.items) ? d.items : undefined
    meta.needs = d.needs
    meta.off = d.off
    meta.now = d.now ?? ts // not in journals before 0.16
    meta.once = d.once
    meta.order = d.order
    delete meta.accepted
    delete meta.held
    delete meta.told
    delete node.proposals
    delete node.independence
    node.items = meta.items ? { total: meta.items.length, done: 0, failed: 0, ...(meta.off ? { skipped: meta.off.length } : {}) } : undefined
    delete node.failed
    delete node.artifacts
    restartChats(node, d.kept)
    const kept = restore(meta, d.kept, node.children)
    if (kept.length) node.artifacts = kept
    fold.forced = fold.forced.filter((id) => id !== node.id)
  } else if (event.type === "attempt_started" && node && meta && current) {
    const next: Unit = unit ?? { index: d.index, state: "running", attempts: 0, failures: 0 }
    const attempt: Attempt = { n: d.attempt, ...(d.index === undefined ? {} : { index: d.index as number }), started_at: ts, status: "running", model: d.model, ...(d.model_unused ? { model_unused: true as const } : {}) }
    Object.assign(next, { state: "running", attempts: d.attempt, attempt, started_at: ts, ended_at: undefined, error: undefined, child: undefined, childWaiting: false, sent: false, waited: 0, model_unused: attempt.model_unused })
    meta.units[unitKey(d.index)] = next
    delete meta.held
    node.attempts.push(attempt)
    if (d.model) node.model = d.model
    if (d.worktree) {
      node.worktree = d.worktree
      meta.worktrees[unitKey(d.index)] = d.worktree
    }
  } else if (event.type === "node_held" && meta && current) {
    foldHeld(meta, d, ts)
  } else if (event.type === "attempt_finished" && node && meta && current && unit) {
    foldUsage(fold, node.id, d.usage)
    foldCalled(fold, node.id, unit.child ?? `${node.id}.${d.visit}.${d.index ?? ""}`, d.called)
    if (unit.attempt) Object.assign(unit.attempt, { session: d.session, model: d.model ?? unit.attempt.model, usage: d.usage, exit_code: d.exit_code })
    if (d.model) node.model = d.model
    if (d.independence) node.independence = d.independence
    if (d.session) meta.sessions[unitKey(d.index)] ??= d.session
    // A reply does not finish a conversation.
    if (d.status === "succeeded" && node.chat) endAttempt(unit, "succeeded", ts)
    else settle(unit, d.status === "succeeded", ts, d.output, d.error)
    const left = node.sent?.find((s) => s.index === d.index)
    if (left && unit.sent) left.ok = d.status === "succeeded"
    if (d.artifacts) unit.artifacts = d.artifacts
    if (d.suspended) {
      unit.failures--
      unit.state = "approved"
    }
    foldStopped(unit, d)
  } else if (event.type === "node_waiting" && node && meta && current && (unit || d.request?.picking)) {
    // A person picking a proposal is a unit of its own, with no attempt.
    unit ??= meta.units[unitKey(d.index)] = { index: d.index, state: "running", attempts: 0, failures: 0 }
    if (d.request) {
      unit.request = d.request
      unit.reminded = false
      if (d.request.kind === "human") unit.state = "running"
      if (d.request.kind === "tool") unit.asked_at = ts
    } else if (d.problem !== undefined) unit.awaits = { ...unit.awaits!, problem: d.problem ?? undefined }
    else if (d.until || d.awaits) Object.assign(unit, { until: d.until, awaits: d.awaits && { what: d.awaits, since: ts, until: d.until } })
    else unit.childWaiting = d.child === true
  } else if (event.type === "node_reminded" && unit && current) {
    unit.reminded = true
  } else if (event.type === "node_approved" && unit?.request && current) {
    unit.request = withApprovals(unit.request, d.approvals ?? [])
  } else if (event.type === "node_decided" && node && meta && current && unit?.request) {
    const kind = unit.request.kind
    unit.request = undefined
    // The attempt is still at work: only the time it waited is kept.
    if (kind === "tool") unit.waited = (unit.waited ?? 0) + Date.parse(ts) - Date.parse(unit.asked_at!)
    else if (kind === "human") settle(unit, true, ts, d.output ?? { choice: d.choice, note: d.note, fields: d.fields, by: d.by, ...(d.approvals ? { approvals: d.approvals.map(({ by, at, note }: Approval) => ({ by, at, note })) } : {}) })
    else if (d.choice === "rerun") Object.assign(unit, { state: "approved", cuts: 0 })
    else if (d.choice === "skip") settle(unit, true, ts, null)
    else settle(unit, false, ts, null, { code: "interrupted", message: d.note || "failed by a person after an interruption", retryable: false })
  } else if (event.type === "child_started" && node && current && unit) {
    unit.child = d.run
    node.children[d.index ?? 0] = d.run
    if (!fold.children.includes(d.run)) fold.children.push(d.run)
    delete meta!.onward?.[unitKey(d.index)]
  } else if (event.type === "write_sent" && current && unit) {
    unit.sent = true
    node.sent ??= []
    const mine = node.sent.find((s) => s.index === d.index)
    if (mine) mine.ok = false
    else node.sent.push({ ...(d.index === undefined ? {} : { index: d.index as number }), ok: false })
  } else if (event.type === "attempt_spent" && node) {
    // It was cancelled or timed out before: only what it used is new.
    foldUsage(fold, node.id, d.usage)
    const spent = node.attempts.findLast((a) => a.n === d.attempt && a.index === d.index && a.status !== "running" && !a.usage)
    if (spent) spent.usage = d.usage
  } else if (event.type === "node_interrupted" && node && current && unit) {
    foldUsage(fold, node.id, d.usage)
    endAttempt(unit, "interrupted", ts)
    if (unit.attempt && d.usage) unit.attempt.usage = d.usage
    foldCut(unit, d)
  } else if (event.type === "node_finished" && node && meta) {
    node.status = d.status
    if (d.output !== undefined) node.output = d.output
    node.error = d.error
    if (d.failed) node.failed = d.failed
    if (d.skipped && node.items) node.items.skipped = d.skipped
    node.ended_at = ts
    node.request = undefined
    meta.active = false
    if (d.picked) pickProposal(node, meta, d.picked)
  } else if (event.type === "node_skipped" && node) {
    node.status = "skipped"
    node.ended_at = ts
    for (const edge of run.def.edges) if (edge.from === node.id) run.edges[edge.id]!.status = "not_taken"
  } else if (event.type === "edges_resolved") {
    for (const [id, status] of Object.entries(d.edges as Record<string, "taken" | "not_taken">)) run.edges[id]!.status = status
    if (d.exhausted) fold.exhausted = d.node
    if (d.loop) {
      run.edges[d.loop.edge]!.loops++
      for (const id of d.loop.renew ?? []) run.edges[id]!.loops = 0
      resetNodes(fold, d.loop.reset, ts)
      // Work sent back by a loop is done again, every item of it.
      for (const id of d.loop.reset as string[]) {
        const m = fold.nodes[id]
        if (!m) continue
        delete m.previous
        delete m.onward
        m.since = run.nodes[id]!.visit + 1
      }
      const target = run.def.edges.find((e) => e.id === d.loop.edge)!.to
      fold.forced = [...fold.forced.filter((id) => !d.loop.reset.includes(id)), target]
    }
  }
  if (node && meta && (current || event.type === "chat_message")) foldChat(fold, event, node, meta, unitKey(d.index))
  derive(fold, node?.id)
}
