// Where a conversation stands, in words. Pure.
import type { ChatNode, ChatState } from "../../../../../src/flow/types.ts"
import type { Message } from "../../blocks/conversation"
import { dateText } from "../../data/format.ts"
import { plural } from "../../model/format.ts"

export type ChatStage = { /** What the agent is doing. */ busy?: string; closed?: string; failed?: string; ended: boolean; draft: boolean; full: boolean }

/** `over`: the step or its run has ended, whatever the conversation says. */
export function chatStage(chat: ChatState, node: ChatNode, over: boolean): ChatStage {
  const draft = chat.draft !== undefined
  const full = chat.turns >= node.max_turns
  if (chat.done || over) return { ended: true, draft: false, full, closed: "This conversation has ended." }
  if (chat.ending && !draft && !chat.error) return { ended: false, draft, full, busy: "The agent is writing the result", closed: "" }
  return {
    ended: false, draft, full,
    busy: chat.replying ? "The agent is writing" : undefined,
    failed: chat.error && !chat.replying ? chat.error.message : undefined,
    closed: full && !draft && !chat.replying ? `The agent has given its ${plural(node.max_turns, "answer")}. Choose how to end it.` : undefined,
  }
}

/** Today's messages say the hour, older ones the day too. `at` leaves out what came later. */
export function messagesOf(chat: ChatState, at: number | null, now = Date.now()): Message[] {
  const today = dateText(new Date(now).toISOString(), "date")
  return chat.messages.filter((message) => at === null || Date.parse(message.at) <= at).map((message, i) => {
    const full = dateText(message.at, "datetime") ?? message.at
    return { id: String(i), who: message.by === "person" ? "You" : "Agent", own: message.by === "person", ...(message.who ? { said: message.who } : {}), text: message.text, title: full, time: dateText(message.at, "date") === today ? full.slice(-5) : full }
  })
}
