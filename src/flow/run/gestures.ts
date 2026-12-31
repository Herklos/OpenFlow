// Owner gestures. Each is checked against the folded state, then journaled.
import { applyMerge } from "../records/merge/apply.ts"
import { applyDistinct } from "../records/merge/people.ts"
import { missingRecord, notOffered, recordTitle } from "../records/inputs.ts"
import { existsSync } from "node:fs"
import { applyEvalAdd } from "../evals/add.ts"
import { applyForget } from "../privacy/forget.ts"
import { applyKind } from "../records/change-kind.ts"
import { applyRecord } from "../records/gesture.ts"
import { applyImport } from "../records/transfer/apply.ts"
import { endChat, retryChats, say } from "../talk/gesture.ts"
import { retried } from "./items/onward.ts"
import { resendMessage, resends, retryPlan } from "./items/resend.ts"
import type { FlowDef, Gesture, Json, RunState } from "../types.ts"
import { finishRun } from "./act.ts"
import { checkFields } from "./exec/human.ts"
import { type Persons, prepareFlow } from "./exec/flow.ts"
import { offeredStart } from "../host/triggers/refused.ts"
import { TERMINAL, unitKey, type Unit } from "./fold.ts"
import { counted, nameOf, refused, approvalsOf, unattended, peopleFields } from "../people/may.ts"
import { answer } from "../gateway/asks.ts"
import { journalPath } from "./journal.ts"
import { readEvents } from "./read.ts"
import { freeRunId, type Host, type Live } from "./live.ts"

/** What only the host adds to a start: a gesture from the inbox cannot carry these. */
export type HostStart = Omit<Extract<Gesture, { type: "start" }>, "trigger"> & { trigger?: RunState["trigger"]; cause?: RunState["cause"] }

export type Applied = { ok: true; run?: string; data?: Json } | { ok: false; error: string; message: string; /** The input or field that was refused, when it is about one. */ field?: string; data?: Json }

export type GestureHost = Host & {
  live(id: string): Live | undefined
  children(id: string): Live[]
  /** What `run_resumed` records so that budgets count from now. */
  allowance(live: Live): Record<string, unknown>
}

const PHONE_WAIT_MS = 30_000

/** Refusals of a start that take no work away: the host closes, the flow asked to skip a second run, the run is there already. */
export const refusedOnPurpose = (error: string) => ["closed", "skipped", "run_exists"].includes(error)

const no = (error: string, message: string, field?: string): Applied => ({ ok: false, error, message, ...(field === undefined ? {} : { field }) })

/** Whether the journal of the run already holds what this gesture did. */
const journaled = (root: string, run: string, id: string) => readEvents(root, run).some((event) => event.data.gesture === id)

/** `id` names the gesture's file: what it does is marked with it, so that a second reading does nothing again. */
export function applyGesture(given: GestureHost, gesture: Gesture, sentAt?: number, id?: string): Applied {
  if (id !== undefined && "run" in gesture && gesture.type !== "start" && gesture.type !== "eval_add" && existsSync(journalPath(given.options.root, gesture.run!)) && journaled(given.options.root, gesture.run!, id)) {
    return { ok: true, run: gesture.run }
  }
  const host: GestureHost = id === undefined ? given : { ...given, emit: (live, type, data) => given.emit(live, type, { ...data, gesture: id }) }
  if (gesture.type === "start") return start(host, gesture)
  if (gesture.type === "retry") return retry(host, gesture)
  if (gesture.type === "import") return applyImport(host.options.root, gesture, host.now(), gesture.by, id)
  if (gesture.type === "kind") return applyKind(host.options.root, gesture, host.now())
  if (gesture.type === "record") return applyRecord(host.options.root, gesture, host.now(), gesture.by, id)
  if (gesture.type === "forget") return applyForget(host.options.root, gesture.id, host.now(), { plan: gesture.plan, cases: gesture.cases, linked: gesture.linked })
  if (gesture.type === "merge") return applyMerge(host.options.root, gesture.keep, gesture.gone, host.now(), gesture.plan)
  if (gesture.type === "distinct") return applyDistinct(host.options.root, gesture.a, gesture.b, host.now())
  if (gesture.type === "eval_add") return applyEvalAdd(host.options.root, gesture, (run) => host.lookup(run), id)
  const live = host.live(gesture.run)
  if (!live) return host.lookup(gesture.run) ? no("finished", `run ${gesture.run} has finished`) : no("unknown_run", `no run ${gesture.run}`)
  if (gesture.type === "decide") return gesture.all ? decideAll(host, live, gesture, sentAt) : decide(host, live, gesture, sentAt)
  if (gesture.type === "say") return say(host, live, gesture)
  if (gesture.type === "cancel") {
    const who = gesture.by === undefined ? undefined : `cancelled by ${nameOf(host.options.config().people, gesture.by)}`
    finishRun(host, live, "cancelled", { code: "cancelled", message: [who, gesture.note].filter(Boolean).join(": ") || "cancelled" }, gesture.by)
    return { ok: true, run: live.id }
  }
  setPaused(host, live, gesture.type === "pause", gesture.by)
  return { ok: true, run: live.id }
}

function setPaused(host: GestureHost, live: Live, paused: boolean, by?: string) {
  // A pause by the owner also takes over from a suspended provider, a daily cap or the limit of a chain, which would lift without the owner.
  const waits = live.fold.run.pause?.reason === "provider"
  const taken = paused && (waits || !!live.fold.dayPause || !!live.fold.chainPause)
  if (live.fold.paused !== paused || taken) host.emit(live, paused ? "run_paused" : "run_resumed", { ...(paused ? { reason: "owner" } : waits ? {} : host.allowance(live)), ...(by === undefined ? {} : { by }) })
  for (const child of host.children(live.id)) setPaused(host, child, paused, by)
}

/** Runs of one flow are told apart by their title: with none given, the first line of the first required text input, or the title of the record it names. */
function titleOf(root: string, { def, inputs }: { def: FlowDef; inputs: Record<string, Json> }): string | undefined {
  const key = Object.keys(def.inputs).find((k) => def.inputs[k]!.required && def.inputs[k]!.type === "string")
  const value = key === undefined ? "" : String(inputs[key] ?? "")
  const line = (recordTitle(root, key === undefined ? undefined : def.inputs[key]!.kind, value) ?? value).trim().split("\n")[0]!.trim()
  if (line) return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

function start(host: GestureHost, gesture: HostStart): Applied {
  const { root } = host.options
  const id = gesture.run ?? freeRunId(root, host.now())
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return no("invalid_run", `not a run id: ${id}`)
  // The same gesture may arrive twice from the inbox.
  if (existsSync(journalPath(root, id))) return host.lookup(id)?.flow === gesture.flow ? { ok: true, run: id } : no("run_exists", `run ${id} already exists`)
  const trigger = gesture.trigger ?? "manual"
  const persons = host.options.noPerson || host.options.dry ? "any" : trigger === "manual" || trigger === "agent" ? "named" : "kept"
  const prepare = (as: Persons) => prepareFlow(root, host.options.config(), gesture.flow, gesture.inputs ?? {}, host.options.anyRecord, undefined, as)
  let prepared = prepare(persons)
  if (!prepared.ok && prepared.persons && offeredStart(root, gesture.flow, prepared.persons, gesture.inputs ?? {})) prepared = prepare("kept")
  if (!prepared.ok) return no(prepared.error, prepared.message, prepared.field)
  // Triggers, agents and flows that call flows are not held to `when`: it says what a person is offered.
  const left = trigger === "manual" && !host.options.noPerson ? notOffered(root, prepared.data.def.inputs, prepared.data.inputs) : undefined
  if (left) return no("record_not_offered", `inputs.${left.name}: ${left.message}`, left.name)
  const holder = host.busy(prepared.data.flow, prepared.data.queue)
  if (holder) return no("skipped", `run ${holder} of "${gesture.flow}" for "${prepared.data.queue!.key.slice(0, 100)}" is still going: this one is not started (one_at_a_time, else: skip)`)
  host.create(id, { ...prepared.data, trigger, cause: gesture.cause, by: gesture.by, title: gesture.title ?? titleOf(root, prepared.data) })
  return { ok: true, run: id }
}

function decide(host: GestureHost, live: Live, gesture: Extract<Gesture, { type: "decide" }>, sentAt?: number): Applied {
  const state = live.fold.run.nodes[gesture.node]
  const meta = live.fold.nodes[gesture.node]
  if (!state || !meta) return no("unknown_node", `no node "${gesture.node}"`)
  const asking = Object.values(meta.units).filter((u) => u.request)
  const unit: Unit | undefined = gesture.index === undefined && asking.length === 1 ? asking[0] : meta.units[unitKey(gesture.index)]
  const visit = (gesture as { visit?: number }).visit
  if (meta.active && state.chat && unit && !unit.request && unit.state !== "done") return no("busy", `the agent of "${gesture.node}" is still at work: choose when it has answered`)
  if (!meta.active || !unit?.request || (visit !== undefined && visit !== state.visit)) {
    const output = state.output as { by?: Json; choice?: Json } | undefined
    const taken = [unit?.output as typeof output, output].find((o) => o?.by === "due" || o?.by === "rule")
    const first = taken?.by === "rule" ? `a rule answered "${gesture.node}" first` : `the due date of "${gesture.node}" passed first`
    return no("stale", taken ? `${first}: "${String(taken.choice)}" was taken` : `"${gesture.node}" is not waiting for this decision`)
  }
  const request = unit.request
  if (gesture.since !== undefined && gesture.since !== request.since) return no("stale", `"${gesture.node}" asks something else now: read it, then answer`)
  // A second click, or an answer that waited: the agent has asked something else since, with other arguments.
  if (request.kind === "tool" && sentAt !== undefined && sentAt < Date.parse(request.since)) return no("stale", `"${gesture.node}" asks about another call now: read it, then answer`)
  // A phone was told that its answer counts now or not at all.
  if (gesture.phone && (sentAt === undefined || host.now().getTime() - sentAt > PHONE_WAIT_MS)) return no("stale", "this answer from a phone came too late: read the question again, then answer")
  const option = request.options.find((o) => o.id === gesture.choice)
  if (!option) return no("invalid_choice", `choose one of: ${request.options.map((o) => o.id).join(", ")}`)
  const people = host.options.config().people
  const by = gesture.by ?? "owner"
  // A test case and a dry run answer for everybody.
  const all = host.options.noPerson || !!host.options.dry
  const node = live.fold.run.def.nodes.find((n) => n.id === gesture.node)!
  const not = all ? undefined : refused(people, request, by, option) ?? unattended(node.type === "human" ? node.options.find((o) => o.id === option.id) : undefined, by)
  if (not) return no(not.error, not.message)
  // A test case and a dry run take any text.
  const persons = peopleFields(all ? undefined : people, request.fields, (gesture.fields ?? {}) as Record<string, Json>)
  if (persons.problem) return no("invalid_fields", `field "${persons.problem.name}": ${persons.problem.message}`, persons.problem.name)
  const checked = checkFields(request.fields, persons.fields, option)
  if ("problem" in checked) return no("invalid_fields", checked.problem)
  const missing = missingRecord(host.options.root, request.fields, checked.fields)
  if (missing) return no("invalid_fields", `field "${missing.name}": ${missing.message}`)
  // A rule and a due date are not a person choosing.
  const left = by === "owner" || by === "you" || Object.hasOwn(people ?? {}, by) ? notOffered(host.options.root, request.fields, checked.fields, live.fold.run.inputs) : undefined
  if (left) return no("record_not_offered", `field "${left.name}": ${left.message}`, left.name)
  if (node.type === "chat" && request.chat) return endChat(host, live, node, unit, gesture)
  const needed = all ? 1 : approvalsOf(option)
  const approvals = needed > 1 ? counted(request, { by, at: host.now().toISOString(), choice: option.id, note: gesture.note ?? "", fields: checked.fields }) : undefined
  if (approvals && approvals.length < needed) {
    host.emit(live, "node_approved", { node: gesture.node, visit: state.visit, index: unit.index, choice: option.id, by, approvals })
    return { ok: true, run: live.id, data: { approved: approvals.length, of: needed } }
  }
  host.emit(live, "node_decided", { node: gesture.node, visit: state.visit, index: unit.index, choice: gesture.choice, note: gesture.note ?? "", fields: checked.fields, by, ...(approvals ? { approvals } : {}), ...(gesture.rule ? { rule: gesture.rule } : {}), ...(gesture.phone ? { phone: gesture.phone } : {}), ...(request.picking ? { picking: true } : {}) })
  if (request.kind === "tool") answer(live, { node: gesture.node, visit: state.visit, index: unit.index, attempt: unit.attempts }, gesture.choice === "allow", gesture.note)
  return { ok: true, run: live.id }
}

/** After a crash each item of a fan-out asks its own question: one answer for those of the same kind with the same choices. */
function decideAll(host: GestureHost, live: Live, gesture: Extract<Gesture, { type: "decide" }>, sentAt?: number): Applied {
  const asking = Object.values(live.fold.nodes[gesture.node]?.units ?? {}).filter((u) => u.request)
  const first = asking.find((u) => u.index === gesture.index) ?? asking[0]
  const same = (u: Unit) => u.request!.kind === first!.request!.kind && u.request!.options.map((o) => o.id).join() === first!.request!.options.map((o) => o.id).join()
  const { all, index, since, ...one } = gesture
  if (!first) return decide(host, live, one, sentAt)
  // Each call has arguments of its own: one yes must not send those nobody read.
  if (first.request!.kind === "tool" && gesture.choice === "allow") return no("one_by_one", `"${gesture.node}" asks to send several things: allow each one after reading it`)
  let answered = 0
  for (const unit of asking.filter(same)) {
    const result = decide(host, live, { ...one, ...(unit.index === undefined ? {} : { index: unit.index }) }, sentAt)
    if (!result.ok) return answered ? { ...result, message: `${answered} answered, then: ${result.message}` } : result
    answered++
  }
  return { ok: true, run: live.id, data: { answered } }
}

function retry(host: GestureHost, gesture: Extract<Gesture, { type: "retry" }>): Applied {
  const run = host.lookup(gesture.run)
  if (!run) return no("unknown_run", `no run ${gesture.run}`)
  if (!TERMINAL.has(run.status)) {
    const live = host.live(run.id)
    return live ? retryChats(host, live, gesture.node) : no("not_finished", `run ${run.id} is still ${run.status}`)
  }
  if (run.parent) return no("child_run", `retry the parent run ${run.parent.run}`)
  const plan = retryPlan(run, gesture.node)
  if ("error" in plan) return no(plan.error, plan.message)
  const world = { root: host.options.root, config: host.options.config(), read: (id: string) => host.lookup(id) }
  const again = gesture.resend ? [] : resends(world, run, plan.reset, !!gesture.all)
  if (again.length) return { ok: false, error: "resends_writes", message: resendMessage(again), data: again }
  const data = retried(world, run, gesture)
  if ("error" in data) return no(data.error, data.message)
  const live = host.reopen(run.id)
  if (!live) return no("unknown_run", `no run ${gesture.run}`)
  host.emit(live, "run_retried", gesture.by === undefined ? data : { ...data, by: gesture.by })
  return { ok: true, run: run.id }
}
