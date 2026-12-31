// The conversation of a `chat` node as folded from the journal. A unit of a chat is never done by a reply:
// it goes back to the person (`running`, with a request) or on to the next reply (`approved`).
import type { Fold, NodeMeta, Unit } from "../run/fold.ts"
import type { ChatNode, ChatState, FlowEvent, NodeState } from "../types.ts"

export const chatOf = (node: NodeState, index?: number): ChatState | undefined => node.chat?.find((c) => c.index === index)

export const isFull = (node: ChatNode, chat: ChatState) => chat.turns >= node.max_turns

/** The result is shown and no reply is left: a message says what is wrong with it. */
export const canCorrect = (node: ChatNode, chat: ChatState) => isFull(node, chat) && chat.draft !== undefined

/** The person has the last word, or the agent has yet to open. */
export function needsReply(node: ChatNode, chat: ChatState): boolean {
  if (isFull(node, chat)) return false
  const last = chat.messages.at(-1)
  return last ? last.by === "person" : node.opens === "agent"
}

/** An attempt is wanted: a reply, or the output of a conversation that is ending. */
export const owes = (node: ChatNode, chat: ChatState) => (chat.ending ? chat.draft === undefined : needsReply(node, chat))

function ensure(node: NodeState, index: number | undefined): ChatState {
  const found = chatOf(node, index)
  if (found) return found
  const chat: ChatState = { ...(index === undefined ? {} : { index }), messages: [], replying: false, turns: 0 }
  node.chat = [...(node.chat ?? []), chat].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  return chat
}

/** The person's part is over: an attempt follows. */
function goOn(unit: Unit) {
  unit.request = undefined
  unit.state = "approved"
  unit.failures = 0
  unit.error = undefined
}

/** A new visit starts new conversations; an item that a retry keeps also keeps its own. */
export function restartChats(node: NodeState, kept?: { items: [number, number][] }) {
  if (!node.chat) return
  const chats = (kept?.items ?? []).flatMap(([now, old]) => {
    const found = chatOf(node, old)
    return found ? [{ ...found, index: now }] : []
  })
  if (chats.length) node.chat = chats
  else delete node.chat
}

export function stopReplies(node: NodeState) {
  for (const chat of node.chat ?? []) chat.replying = false
}

/** What an event means for a conversation. The generic fold runs first, except where `fold.ts` leaves a case to this. */
export function foldChat(fold: Fold, event: FlowEvent, state: NodeState, meta: NodeMeta, key: string) {
  const def = fold.run.def.nodes.find((n) => n.id === state.id)
  if (def?.type !== "chat") return
  const d = event.data as any
  const index: number | undefined = d.index
  let unit: Unit | undefined = meta.units[key]
  if (event.type === "node_waiting") {
    if (!d.request?.chat) return
    unit ??= meta.units[key] = { index, state: "running", attempts: 0, failures: 0 }
    const chat = ensure(state, index)
    chat.replying = false
    chat.since ??= d.request.since
    Object.assign(unit, { state: "running", request: d.request, failures: 0, reminded: !!chat.reminded })
    return
  }
  const chat = event.type === "attempt_started" ? ensure(state, index) : chatOf(state, index)
  if (!chat || !unit) return
  if (event.type === "attempt_started") {
    chat.replying = true
    chat.asked = chat.messages.length
    delete chat.error
  } else if (event.type === "chat_message") {
    const message = { by: d.by, ...(d.who ? { who: d.who } : {}), text: d.text, at: event.ts, ...(d.usage ? { usage: d.usage } : {}), ...(d.model ? { model: d.model } : {}) }
    if (d.by === "agent") {
      // Before what was said meanwhile: that is answered in the next turn.
      chat.messages.splice(chat.asked ?? chat.messages.length, 0, message)
      chat.turns++
      chat.replying = false
      unit.failures = 0
      unit.state = needsReply(def, chat) ? "approved" : "running"
    } else {
      chat.messages.push(message)
      // With no reply left, what is said about a result has it written again, for the same choice.
      if (canCorrect(def, chat)) chat.wrong = chat.draft
      else delete chat.ending
      delete chat.draft
      // A question about a write is the attempt's own: it stays open, and the attempt goes on.
      if (unit.request?.kind === "human" || (unit.state === "running" && !chat.replying && !unit.request)) {
        delete chat.error
        goOn(unit)
      }
    }
  } else if (event.type === "chat_ending") {
    chat.ending = { choice: d.choice, note: d.note, by: d.by }
    delete chat.draft
    delete chat.error
    goOn(unit)
  } else if (event.type === "chat_retried") {
    delete chat.error
    goOn(unit)
  } else if (event.type === "node_decided") {
    // While the agent replies, what was decided is a write it asked about.
    // A yes to making a stopped or interrupted reply again ends nothing.
    if (!chat.replying && unit.state !== "approved") chat.done = true
  } else if (event.type === "node_reminded") {
    chat.reminded = true
  } else if (event.type === "node_interrupted") {
    chat.replying = false
    chat.session = d.session ?? chat.session
  } else if (event.type === "attempt_finished") {
    chat.replying = false
    // A stopped reply is taken up again in its session: nothing to tell the person.
    if (d.error?.code === "over_budget") chat.session = d.session ?? chat.session
    else if (d.status !== "succeeded") {
      chat.error = d.error
      return
    }
    if (d.status !== "succeeded") return
    chat.session = d.session
    if (d.draft !== undefined && chat.ending) {
      chat.draft = d.draft
      delete chat.wrong
    }
    unit.failures = 0
    unit.state = owes(def, chat) ? "approved" : "running"
  }
}
