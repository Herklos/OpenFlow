// What one node of a run holds that the run page reads on its own: a conversation, or proposals.
import { chatOf } from "../talk/transcript.ts"
import type { NodeState, RunState } from "../types.ts"
import type { MessagesPayload, ProposalsPayload } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"

function messages(run: RunState, state: NodeState, index: number | undefined): MessagesPayload {
  const node = run.def.nodes.find((n) => n.id === state.id)!
  if (node.type !== "chat") throw new HttpError(404, "not_chat", `"${node.id}" is not a chat node.`)
  const chats = state.chat ?? []
  if (index === undefined && node.for_each && chats.length > 1) throw new HttpError(400, "invalid_query", `"${node.id}" holds ${chats.length} conversations: give index.`)
  const chat = index === undefined ? chats[0] : chatOf(state, index)
  if (!chat) return { messages: [], turn: node.opens, turns: 0, max_turns: node.max_turns }
  // `replying` is the agent at work; a person's message not yet taken up is also the agent's turn.
  const agent = !chat.done && state.status !== "cancelled" && (chat.replying || (!chat.error && chat.draft === undefined && chat.messages.at(-1)?.by === "person"))
  const who = { agent: node.role, person: state.request?.assignee }
  return {
    messages: chat.messages.map(({ by, text, at }, i) => ({ n: i + 1, by, ...(who[by] ? { who: who[by] } : {}), at, text })),
    turn: agent ? "agent" : "person",
    turns: chat.turns,
    max_turns: node.max_turns,
    ...(chat.draft === undefined ? {} : { draft: chat.draft }),
  }
}

function proposals(run: RunState, state: NodeState): ProposalsPayload {
  const node = run.def.nodes.find((n) => n.id === state.id)!
  if (node.type !== "agent" || !node.proposals) throw new HttpError(404, "no_proposals", `"${node.id}" has no proposals.`)
  return { proposals: (state.proposals ?? []).map(({ index: _, ...one }) => one) }
}

export function nodeRead(run: RunState, id: string, what: string, index: number | undefined): Reply | undefined {
  if (what !== "messages" && what !== "proposals") return
  if (!Object.hasOwn(run.nodes, id)) throw new HttpError(404, "unknown_node", `The run has no node "${id}".`)
  return ok(what === "messages" ? messages(run, run.nodes[id]!, index) : proposals(run, run.nodes[id]!))
}
