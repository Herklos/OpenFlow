// `decide`, `cancel`, `pause`, `resume`, `retry`: gesture files for the host.
import { hostStatus } from "../host/index.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { readNeeds } from "../run/index.ts"
import type { Gesture } from "../types.ts"
import { CliError, findRun, pairs, parse, projectRoot, QUEUED, whole, type Command, type Context } from "./common.ts"
import { fieldValue } from "./follow.ts"

async function send(context: Context, root: string, gesture: Gesture, done: string): Promise<number> {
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

export const decide: Command = (context, argv) => {
  const args = parse(argv, { note: "string", field: "list", index: "string" }, 3, 3, "decide <run> <node> <choice> [--note t] [--field k=v]... [--index n]")
  const root = projectRoot(context.cwd)
  const [id, node, choice] = args.args as [string, string, string]
  const run = findRun(root, id)
  const index = whole(args.text("index"), "--index")
  const asking = readNeeds(root).filter((need) => need.run === id && need.node === node && (index === undefined || need.index === index))
  if (!asking.length) throw new CliError(`${node} in ${id} is not waiting for a decision`)
  if (asking.length > 1) throw new CliError(`${node} asks for ${asking.length} items: name one with --index`)
  const need = asking[0]!
  const options = need.request.options.map((o) => o.id)
  if (!options.includes(choice)) throw new CliError(`choose one of: ${options.join(", ")}`)
  const fields = Object.fromEntries(Object.entries(pairs(args.list("field"), "--field"))
    .map(([name, value]) => [name, fieldValue(need.request.fields[name]?.type ?? "string", value)]))
  // The visit makes a late answer stale instead of answering a question not yet asked.
  const gesture: Gesture = {
    type: "decide", run: id, node, choice, visit: run.nodes[node]!.visit, by: "owner", fields,
    ...(need.index === undefined ? {} : { index: need.index }), ...(args.text("note") === undefined ? {} : { note: args.text("note")! }),
  }
  return send(context, root, gesture, `${node}: ${choice}`)
}

const control = (type: "cancel" | "pause" | "resume" | "retry", done: string): Command => (context, argv) => {
  const usage = type === "retry" ? "retry <run> [node]" : type === "cancel" ? "cancel <run> [--note t]" : `${type} <run>`
  const args = parse(argv, type === "cancel" ? { note: "string" } : {}, 1, type === "retry" ? 2 : 1, usage)
  const root = projectRoot(context.cwd)
  const [id, node] = args.args as [string, string | undefined]
  findRun(root, id)
  const note = type === "cancel" ? args.text("note") : undefined
  const gesture = { type, run: id, ...(node === undefined ? {} : { node }), ...(note === undefined ? {} : { note }) } as Gesture
  return send(context, root, gesture, `${id} ${done}`)
}

export const cancel = control("cancel", "cancelled")
export const pause = control("pause", "paused")
export const resume = control("resume", "resumed")
export const retry = control("retry", "retrying")
