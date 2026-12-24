// `decide`, `cancel`, `pause`, `resume`, `retry`. With a host they are gesture files; without one they are applied here.
import { hostStatus } from "../host/index.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { checkFields } from "../run/exec/human.ts"
import { readNeeds, readRun } from "../run/index.ts"
import { resendLine, resends, retryPlan } from "../run/items/resend.ts"
import type { Gesture, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { CliError, findRun, pairs, parse, projectConfig, projectRoot, QUEUED, USAGE, whole, type Command, type Context } from "./common.ts"
import { fieldValue, treeOf } from "./follow.ts"
import { applyHere, carry, decideCommand, openHost } from "./hosting.ts"

type Owned = Exclude<Gesture, { type: "start" | "record" }>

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
async function move(context: Context, root: string, run: RunState, gesture: Owned, done: string, detach: boolean): Promise<number> {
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

export const decide: Command = (context, argv) => {
  const args = parse(argv, { note: "string", field: "list", index: "string", detach: "boolean" }, 3, 3, USAGE.decide)
  const root = projectRoot(context.cwd)
  const [ref, node, choice] = args.args as [string, string, string]
  const run = findRun(root, ref)
  const index = whole(args.text("index"), "--index")
  let asking = readNeeds(root).filter((need) => need.run === run.id && need.node === node && (index === undefined || need.index === index))
  if (asking.length > 1) throw new CliError(`${node} asks for ${asking.length} items: name one with --index`)
  if (!asking.length) asking = below(root, run, node, index)
  if (!asking.length) {
    // `last` names the top run, and the question may be asked in one of its subflows.
    const tree = new Set(treeOf(root, run.id).map((r) => r.id))
    const elsewhere = readNeeds(root).filter((need) => tree.has(need.run) && need.node === node && (index === undefined || need.index === index))
    const where = elsewhere.length ? [". It is asked in a subflow:", ...elsewhere.map((need) => `  ${decideCommand(need)}`)].join("\n") : ""
    throw new CliError(`${node} in ${run.id} is not waiting for a decision${where}`)
  }
  if (asking.length > 1) throw new CliError([`${asking.length} questions wait below ${node}: answer one of them`, ...asking.map((n) => `  ${decideCommand(n)}`)].join("\n"))
  const need = asking[0]!
  const target = need.run === run.id ? run : findRun(root, need.run)
  const options = need.request.options.map((o) => o.id)
  if (!options.includes(choice)) throw new CliError(`choose one of: ${options.join(", ")}`)
  const fields = Object.fromEntries(Object.entries(pairs(args.list("field"), "--field"))
    .map(([name, value]) => [name, fieldValue(need.request.fields[name]?.type ?? "string", value)]))
  const checked = checkFields(need.request.fields, fields, need.request.options.find((o) => o.id === choice))
  if ("problem" in checked) throw new CliError(checked.problem)
  // The visit makes a late answer stale instead of answering a question not yet asked.
  const gesture: Owned = {
    type: "decide", run: need.run, node: need.node, choice, visit: target.nodes[need.node]!.visit, by: "owner", fields,
    ...(need.index === undefined ? {} : { index: need.index }), ...(args.text("note") === undefined ? {} : { note: args.text("note")! }),
  }
  const done = `${target === run ? "" : `${need.run} `}${need.node}: ${choice}`
  return move(context, root, run, gesture, done, args.flag("detach"))
}

type Control = "cancel" | "pause" | "resume" | "retry"

/** Why the run cannot take the gesture, so that nothing is queued for nothing. */
function refusal(run: RunState, type: Control, node?: string): string | undefined {
  const ended = run.status === "succeeded" || run.status === "failed" || run.status === "cancelled"
  if (type === "retry") {
    if (!ended) return `run ${run.id} has not ended (it is ${run.status}): retry works on a finished run`
    if (run.parent) return `retry the parent run ${run.parent.run}`
    const plan = retryPlan(run, node)
    return "error" in plan ? plan.message : undefined
  }
  if (ended) return `run ${run.id} has finished (${run.status})`
  if (type === "resume" && run.status !== "paused") return `run ${run.id} is not paused (it is ${run.status})`
}

const DONE: Record<Control, string> = { cancel: "cancelled", pause: "paused", resume: "resumed", retry: "retrying" }

const control = (type: Control): Command => async (context, argv) => {
  const spec = { detach: "boolean" as const, ...(type === "cancel" ? { note: "string" as const } : {}), ...(type === "retry" ? { all: "boolean" as const, yes: "boolean" as const } : {}) }
  const args = parse(argv, spec, 1, type === "retry" ? 2 : 1, USAGE[type])
  const root = projectRoot(context.cwd)
  const [ref, node] = args.args as [string, string | undefined]
  const run = findRun(root, ref)
  const refused = refusal(run, type, node)
  if (refused) throw new CliError(refused)
  const note = type === "cancel" ? args.text("note") : undefined
  const all = type === "retry" && args.flag("all")
  const yes = type === "retry" && args.flag("yes")
  if (type === "retry") {
    const plan = retryPlan(run, node)
    const writes = "error" in plan ? [] : resends((id) => readRun(root, id), run, plan.reset, all)
    if (writes.length) {
      context.out([yes ? "sending again:" : "this retry would send again what the run already sent:", ...writes.map((w) => `  ${resendLine(w)}`)].join("\n"))
      if (!yes) throw new CliError("nothing was retried. Check what the service did with these, then repeat with --yes to send them again")
    }
  }
  const gesture = { type, run: run.id, ...(node === undefined ? {} : { node }), ...(note === undefined ? {} : { note }), ...(all ? { all: true } : {}), ...(yes ? { resend: true } : {}) } as Owned
  const done = `${run.id} ${DONE[type]}`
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
