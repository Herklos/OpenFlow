// The person's side of a conversation: saying something, ending it, and trying a failed turn again.
import type { Applied, GestureHost } from "../run/gestures.ts"
import { unitKey, type Unit } from "../run/fold.ts"
import type { Live } from "../run/live.ts"
import type { ChatNode, Gesture, RunState } from "../types.ts"
import { scopeOf } from "../run/scope.ts"
import { asked } from "../run/state/due.ts"
import { refused } from "../people/may.ts"
import { canCorrect, chatOf, isFull } from "./transcript.ts"
import { chatResult } from "./turn.ts"

export const SAY_MAX = 20_000

const no = (error: string, message: string): Applied => ({ ok: false, error, message })

export function say(host: GestureHost, live: Live, gesture: Extract<Gesture, { type: "say" }>): Applied {
  const state = live.fold.run.nodes[gesture.node]
  const node = live.fold.run.def.nodes.find((n) => n.id === gesture.node)
  if (!state || !node) return no("unknown_node", `no node "${gesture.node}"`)
  if (node.type !== "chat") return no("not_chat", `"${node.id}" is not a chat node: answer it with openflow decide`)
  const meta = live.fold.nodes[node.id]!
  const open = Object.values(meta.units).filter((u) => u.state !== "done")
  const unit: Unit | undefined = gesture.index === undefined && open.length === 1 ? open[0] : meta.units[unitKey(gesture.index)]
  if (!meta.active || !unit || unit.state === "done") {
    return no("stale", gesture.index === undefined && open.length > 1 ? `"${node.id}" holds ${open.length} conversations: name one with --index` : `no conversation is open at "${node.id}"`)
  }
  const by = gesture.by ?? "owner"
  // While the agent answers there is no question that says who it is for.
  const whose = asked({ assignee: node.assignee }, scopeOf(live.fold, node.id, unit.index), host.now().toISOString())
  const not = host.options.noPerson || host.options.dry ? undefined : refused(host.options.config().people, { ...whose, prompt: "", options: [], fields: {}, since: "", kind: "human" }, by)
  if (not) return no(not.error, not.message)
  const text = gesture.text.trim()
  if (!text || text.length > SAY_MAX) return no("invalid_text", text ? `a message is at most ${SAY_MAX} characters` : "there is nothing to say: give some text")
  const chat = chatOf(state, unit.index)
  if (chat && isFull(node, chat) && !canCorrect(node, chat)) return no("turns_exhausted", `the agent gave its ${node.max_turns} replies: choose ${node.options.map((o) => o.id).join(" or ")}`)
  host.emit(live, "chat_message", { node: node.id, visit: state.visit, index: unit.index, by: "person", ...(gesture.by === undefined ? {} : { who: gesture.by }), text })
  return { ok: true, run: live.id }
}

/** `decide` on a chat node, already checked against the question and its options. */
export function endChat(host: GestureHost, live: Live, node: ChatNode, unit: Unit, gesture: Extract<Gesture, { type: "decide" }>): Applied {
  const state = live.fold.run.nodes[node.id]!
  const chat = chatOf(state, unit.index)!
  const base = { node: node.id, visit: state.visit, index: unit.index, choice: gesture.choice, note: gesture.note ?? "", by: gesture.by ?? "owner" }
  if (node.output && chat.draft === undefined) host.emit(live, "chat_ending", base)
  else host.emit(live, "node_decided", { ...base, output: chatResult(chat, gesture.choice) })
  return { ok: true, run: live.id }
}

/** The conversations of a run at work whose last turn failed. */
export function failedChats(run: RunState, node?: string): { node: string; visit: number; index?: number }[] {
  return Object.values(run.nodes).filter((state) => node === undefined || state.id === node).flatMap((state) =>
    (state.chat ?? []).filter((chat) => chat.error && state.status !== "succeeded" && state.status !== "cancelled" && !chat.replying)
      .map((chat) => ({ node: state.id, visit: state.visit, ...(chat.index === undefined ? {} : { index: chat.index }) })))
}

export function retryChats(host: GestureHost, live: Live, node?: string): Applied {
  const found = failedChats(live.fold.run, node)
  if (!found.length) return no("not_finished", `run ${live.id} is still ${live.fold.run.status}`)
  for (const at of found) host.emit(live, "chat_retried", at)
  return { ok: true, run: live.id }
}
