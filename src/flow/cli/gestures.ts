// `decide`, `cancel`, `pause`, `resume`, `retry`. With a host they are gesture files; without one they are applied here.
import { hostStatus } from "../host/index.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { notOffered } from "../records/inputs.ts"
import { checkFields } from "../run/exec/human.ts"
import { readNeeds, readRun } from "../run/index.ts"
import { signed, whoTypes } from "../people/me.ts"
import { approvalsOf, refused } from "../people/may.ts"
import { acceptable, onward, unchanged, type World } from "../run/items/onward.ts"
import { resendLine, resends, retryPlan } from "../run/items/resend.ts"
import type { Gesture, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { failedChats } from "../talk/gesture.ts"
import { CliError, findRun, pairs, parse, projectConfig, projectRoot, QUEUED, USAGE, whole, type Command, type Context } from "./common.ts"
import { tableArgument } from "../files/table/terminal.ts"
import { fieldValue, treeOf } from "./follow.ts"
import { applyHere, carry, decideCommand, openHost } from "./hosting.ts"

type Owned = Exclude<Gesture, { type: "start" | "record" | "import" | "kind" | "forget" | "merge" | "distinct" | "eval_add" }>

async function send(context: Context, root: string, gesture: Owned, done: string): Promise<number> {
  const running = hostStatus(root).running
  const { id } = sendGesture(root, gesture)
  const result = running ? await gestureResult(root, id, 15_000) : undefined
  if (!result) {
    context.out(running ? "queued: the host has not answered yet" : QUEUED)
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  context.out(done)
  return 0
}

/** A gesture that lets a run move: with no host, one is started and the run is followed from its top. */
export async function move(context: Context, root: string, run: RunState, given: Owned, done: string, detach: boolean): Promise<number> {
  const gesture = signed(root, given)
  const host = detach ? undefined : await openHost(context, root)
  if (!host) return send(context, root, gesture, done)
  let top = run
  while (top.parent) {
    const parent = readRun(root, top.parent.run)
    if (!parent) break
    top = parent
  }
  return carry(context, { root, id: top.id, host, gesture, header: done })
}

/** Questions asked in the subflows of a flow node. `index` picks an item of the node when it fans out, else of the question. */
function below(root: string, run: RunState, node: string, index?: number): NeedItem[] {
  const found = run.def.nodes.find((n) => n.id === node)
  if (found?.type !== "flow") return []
  const children = run.nodes[node]!.children
  const picked = found.for_each && index !== undefined ? [children[index]] : children
  const ids = new Set(picked.filter((id): id is string => !!id).flatMap((id) => treeOf(root, id).map((r) => r.id)))
  return readNeeds(root).filter((need) => ids.has(need.run) && (found.for_each || index === undefined || need.index === index))
}

const commands = (needs: NeedItem[]) => needs.map((need) => `  ${decideCommand(need)}`)

/** The one question meant. Without `node`: the only one waiting in the run and its subflows. */
function question(root: string, run: RunState, node: string | undefined, index: number | undefined, all = false): NeedItem {
  const tree = new Set(treeOf(root, run.id).map((r) => r.id))
  const inTree = readNeeds(root).filter((need) => tree.has(need.run) && (index === undefined || need.index === index))
  let asking = node === undefined ? inTree : inTree.filter((need) => need.run === run.id && need.node === node)
  if (node !== undefined && asking.length > 1 && !all) throw new CliError(`${node} asks for ${asking.length} items: name one with --index, or answer them all with --all`)
  // The flow node that called, else the node of that name in a subflow: `last` names the top run.
  if (node !== undefined && !asking.length) asking = below(root, run, node, index)
  if (node !== undefined && !asking.length) asking = inTree.filter((need) => need.node === node)
  if (!asking.length) throw new CliError(node === undefined ? `nothing in ${run.id} waits for a decision` : `${node} in ${run.id} is not waiting for a decision`)
  if (all && asking.every((n) => n.run === asking[0]!.run && n.node === asking[0]!.node)) return asking[0]!
  if (asking.length > 1) throw new CliError([`${asking.length} questions wait ${node === undefined ? `in ${run.id}` : `below ${node}`}: answer one of them`, ...commands(asking)].join("\n"))
  return asking[0]!
}

export const decide: Command = (context, argv) => {
  const args = parse(argv, { note: "string", field: "list", index: "string", detach: "boolean", all: "boolean" }, 2, 3, USAGE.decide)
  const root = projectRoot(context.cwd)
  const ref = args.args[0]!
  const choice = args.args.at(-1)!
  const node = args.args.length === 3 ? args.args[1] : undefined
  const run = findRun(root, ref)
  const all = args.flag("all")
  if (all && args.text("index") !== undefined) throw new CliError("--all answers every item, so it takes no --index")
  const need = question(root, run, node, whole(args.text("index"), "--index"), all)
  const target = need.run === run.id ? run : findRun(root, need.run)
  const options = need.request.options.map((o) => o.id)
  if (!options.includes(choice)) throw new CliError(`choose one of: ${options.join(", ")}`)
  const fields = Object.fromEntries(Object.entries(pairs(args.list("field"), "--field"))
    .map(([name, value]) => {
      const spec = need.request.fields[name]
      return [name, spec?.type === "table" ? tableArgument(name, spec, value, context.cwd) : fieldValue(spec?.type ?? "string", value)]
    }))
  const checked = checkFields(need.request.fields, fields, need.request.options.find((o) => o.id === choice))
  if ("problem" in checked) throw new CliError(checked.problem)
  // Asked here too: with no host the answer is only queued, and the refusal would reach nobody.
  const left = notOffered(root, need.request.fields, checked.fields, target.inputs)
  if (left) throw new CliError(`record_not_offered: field "${left.name}": ${left.message}`)
  const refusal = refused(projectConfig(root).people, need.request, whoTypes(root) ?? "owner", need.request.options.find((o) => o.id === choice))
  if (refusal) throw new CliError(refusal.message)
  // The visit makes a late answer stale instead of answering a question not yet asked.
  const gesture: Owned = {
    type: "decide", run: need.run, node: need.node, choice, visit: target.nodes[need.node]!.visit, by: "owner", fields,
    ...(need.index === undefined ? {} : { index: need.index }), ...(all ? { all: true } : {}), ...(args.text("note") === undefined ? {} : { note: args.text("note")! }),
  }
  const items = all ? readNeeds(root).filter((n) => n.run === need.run && n.node === need.node && n.request.kind === need.request.kind).length : 0
  const approval = approvalsOf(need.request.options.find((o) => o.id === choice))
  const done = `${target === run ? "" : `${need.run} `}${need.node}: ${choice}${items > 1 ? ` for ${items} items` : ""}${approval > 1 ? ` (it takes ${approval} people)` : ""}`
  return move(context, root, run, gesture, done, args.flag("detach"))
}

type Control = "cancel" | "pause" | "resume" | "retry"

/** Why the run cannot take the gesture, so that nothing is queued for nothing. */
function refusal(run: RunState, type: Control, node?: string): string | undefined {
  const ended = run.status === "succeeded" || run.status === "failed" || run.status === "cancelled"
  if (type === "retry") {
    if (!ended && failedChats(run, node).length) return
    if (!ended) return `run ${run.id} has not ended (it is ${run.status}): retry works on a finished run, and on a conversation whose reply failed`
    if (run.parent) return `retry the parent run ${run.parent.run}`
    const plan = retryPlan(run, node)
    return "error" in plan ? plan.message : undefined
  }
  if (ended) return `run ${run.id} has finished (${run.status})`
  if (type === "resume" && run.status !== "paused") return `run ${run.id} is not paused (it is ${run.status})`
}

/** What a retry goes on with, where that is not what one would expect. */
function* retryNotes(world: World, run: RunState, reset: string[], all: boolean): Generator<string> {
  if (!unchanged(world, run)) yield `${run.flow} has changed since ${run.id} was started, and a retry goes on with the flow, the prompts and the models as they were then. openflow run ${run.flow} takes the new ones`
  const { runs, changed } = onward(world, run, reset, all)
  for (const [node, called] of Object.entries(runs)) for (const id of Object.values(called)) yield `${node} goes on in ${id}${world.read(id)?.error?.node ? ` at ${world.read(id)!.error!.node}` : ""}: the steps before are kept. --all starts it again`
  for (const child of changed) yield `${child.parent!.node} starts again from its first step: ${child.flow} has changed since`
}

const DONE: Record<Control, string> = { cancel: "cancelled", pause: "paused", resume: "resumed", retry: "retrying" }

const control = (type: Control): Command => async (context, argv) => {
  const spec = { detach: "boolean" as const, ...(type === "cancel" ? { note: "string" as const } : {}), ...(type === "retry" ? { all: "boolean" as const, yes: "boolean" as const, accept: "boolean" as const } : {}) }
  const args = parse(argv, spec, 1, type === "retry" ? 2 : 1, USAGE[type])
  const root = projectRoot(context.cwd)
  const [ref, node] = args.args as [string, string | undefined]
  const run = findRun(root, ref)
  const refused = refusal(run, type, node)
  if (refused) throw new CliError(refused)
  const note = type === "cancel" ? args.text("note") : undefined
  const all = type === "retry" && args.flag("all")
  const yes = type === "retry" && args.flag("yes")
  const accept = type === "retry" && args.flag("accept")
  const world: World = { root, config: projectConfig(root), read: (id) => readRun(root, id) }
  const taken = accept ? acceptable(world, run, node) : undefined
  if (taken && "error" in taken) throw new CliError(taken.error)
  if (type === "retry" && ["succeeded", "failed", "cancelled"].includes(run.status)) {
    const plan = retryPlan(run, node)
    const writes = "error" in plan ? [] : resends(world, run, plan.reset, all)
    if (writes.length) {
      context.out([yes ? "sending again:" : "this retry would send again what the run already sent:", ...writes.map((w) => `  ${resendLine(w)}`)].join("\n"))
      if (!yes) throw new CliError("nothing was retried. Check what the service did with these, then repeat with --yes to send them again")
    }
    for (const line of "error" in plan ? [] : retryNotes(world, run, plan.reset, all)) context.err(line)
  }
  const gesture = signed(root, { type, run: run.id, ...(node === undefined ? {} : { node }), ...(note === undefined ? {} : { note }), ...(all ? { all: true } : {}), ...(yes ? { resend: true } : {}), ...(accept ? { accept: true } : {}) } as Owned)
  const done = `${run.id} ${DONE[type]}${accept ? ", with the answer that was refused" : ""}`
  const detach = args.flag("detach")
  if (type === "resume" || type === "retry") return move(context, root, run, gesture, done, detach)
  if (!detach && !hostStatus(root).running) {
    // A paused subflow held alone would look like one its parent had dropped.
    if (type === "pause" && run.parent) throw new CliError(`${run.id} is a subflow: pause the parent run ${run.parent.run}`)
    const result = await applyHere(root, projectConfig(root), gesture)
    if (result) {
      if (!result.ok) throw new CliError(result.message)
      context.out(done)
      return 0
    }
  }
  return send(context, root, gesture, done)
}

export const cancel = control("cancel")
export const pause = control("pause")
export const resume = control("resume")
export const retry = control("retry")
