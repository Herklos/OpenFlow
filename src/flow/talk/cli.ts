// `openflow talk` and `openflow say`: a conversation from the terminal, also one asked for inside a subflow.
import { createInterface } from "node:readline"
import { CliError, clean, findRun, parse, projectRoot, USAGE, whole, type Command, type Context } from "../cli/common.ts"
import { follow, treeOf } from "../cli/follow.ts"
import { move } from "../cli/gestures.ts"
import { decideCommand, openHost } from "../cli/hosting.ts"
import { hostStatus } from "../host/index.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { readNeeds, readRun } from "../run/index.ts"
import type { ChatState, Gesture, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { chatAnswer } from "./answer.ts"
import { chatOf } from "./transcript.ts"

type Found = { run: RunState; node: string; index?: number; chat?: ChatState }

/** The conversations open in a run and its subflows. `node` may also name the flow node that called. */
function openChats(root: string, id: string, node: string | undefined, index: number | undefined): Found[] {
  const all = treeOf(root, id).flatMap((run) => run.def.nodes.flatMap((def): (Found & { via?: string })[] => {
    const state = run.nodes[def.id]!
    if (def.type !== "chat" || !["running", "waiting", "retrying", "interrupted"].includes(state.status)) return []
    const via = run.parent ? run.parent.node : undefined
    const items: (number | undefined)[] = def.for_each ? (state.chat ?? []).map((c) => c.index) : [undefined]
    return items.map((i) => ({ run, node: def.id, via, ...(i === undefined ? {} : { index: i }), chat: chatOf(state, i) }))
  }))
  const named = node === undefined ? all : all.filter((c) => c.node === node)
  const found = named.length || node === undefined ? named : all.filter((c) => c.via === node)
  return index === undefined ? found : found.filter((c) => c.index === index)
}

function pick(root: string, id: string, node: string | undefined, index: number | undefined): Found {
  const found = openChats(root, id, node, index)
  if (!found.length) throw new CliError(node === undefined ? `no conversation is open in ${id}` : `no conversation is open at "${node}" in ${id}`)
  if (found.length > 1) {
    const names = found.map((c) => `  ${c.run.id} ${c.node}${c.index === undefined ? "" : ` --index ${c.index}`}`)
    throw new CliError([`${found.length} conversations are open: name one`, ...names].join("\n"))
  }
  return found[0]!
}

const target = (found: Found) => ({ run: found.run.id, node: found.node, ...(found.index === undefined ? {} : { index: found.index }) })

export const say: Command = (context, argv) => {
  const args = parse(argv, { index: "string", detach: "boolean" }, 2, 3, USAGE.say)
  const root = projectRoot(context.cwd)
  const run = findRun(root, args.args[0]!)
  const found = pick(root, run.id, args.args.length === 3 ? args.args[1] : undefined, whole(args.text("index"), "--index"))
  const gesture = { type: "say" as const, ...target(found), text: args.args.at(-1)! }
  return move(context, root, run, gesture, `said to ${found.node}`, args.flag("detach"))
}

function history(context: Context, found: Found) {
  for (const message of found.chat?.messages ?? []) context.out(`${message.by === "agent" ? found.node : "you"}: ${clean(message.text).replace(/\n/g, "\n    ")}`)
}

export const talk: Command = async (context, argv) => {
  const args = parse(argv, { index: "string" }, 1, 2, USAGE.talk)
  const root = projectRoot(context.cwd)
  const top = findRun(root, args.args[0]!)
  const found = pick(root, top.id, args.args[1], whole(args.text("index"), "--index"))
  const at = target(found)
  const host = await openHost(context, root)
  // Lines are kept while the agent answers, so that a script can pipe a whole conversation in.
  const reader = createInterface({ input: process.stdin, output: process.stdout, prompt: "you> " })
  const lines = reader[Symbol.asyncIterator]()
  const stop = new AbortController()
  reader.on("SIGINT", () => stop.abort())
  const line = async () => {
    if (process.stdin.isTTY) reader.prompt()
    const next = await Promise.race([lines.next(), new Promise<undefined>((done) => stop.signal.addEventListener("abort", () => done(undefined), { once: true }))])
    return next?.done ? undefined : next?.value
  }
  const mine = (need: NeedItem) => need.run === at.run && need.node === at.node && need.index === found.index
  const send = async (gesture: Gesture) => {
    if (host) {
      const result = await host.engine.apply(gesture)
      return result.ok ? undefined : result.message
    }
    const result = await gestureResult(root, sendGesture(root, gesture).id, 15_000)
    return result ? (result.ok ? undefined : result.message) : "the host has not answered"
  }
  try {
    history(context, found)
    const since = new Map(treeOf(root, top.id).map((r) => [r.id, r.seq]))
    let left = false
    const answer = async (need: NeedItem) => {
      const gesture = await chatAnswer(need, line, context.out)
      left = !gesture
      return gesture
    }
    // What the person was already asked is in the history; a result or a failure is shown again.
    const now = readNeeds(root).find(mine)
    if (now) {
      const { error, draft, full } = now.request.chat!
      if (error || draft !== undefined || full) context.out(clean(now.request.prompt))
      const gesture = await answer(now)
      const refused = gesture && await send(gesture)
      if (refused) context.err(refused)
    }
    const outcome = left ? { run: readRun(root, top.id), needs: readNeeds(root).filter(mine) } : await follow(context, {
      root, id: top.id, since, print: context.out, signal: stop.signal, alive: () => !!host || hostStatus(root).running, decide: send,
      // Once this conversation is over, the others are left to `decide` and `talk`.
      ask: async (needs) => { const need = needs.find(mine); return need && answer(need) },
    })
    const status = outcome.run?.status ?? "queued"
    context.out(`${top.id} ${status}`)
    const waiting = readNeeds(root).filter((need) => treeOf(root, top.id).some((r) => r.id === need.run))
    for (const need of waiting) context.out(`${need.request.chat ? "go on" : "decide"} with: ${decideCommand(need)}`)
    if (status === "paused") context.out(`resume with: openflow resume ${top.id}`)
    return status === "succeeded" ? 0 : status === "failed" || status === "cancelled" ? 1 : 3
  } finally {
    reader.close()
    await host?.close()
  }
}
