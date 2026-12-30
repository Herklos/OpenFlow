// A line typed at a conversation: a message, or a command that starts with "/".
import { clean, oneLine } from "../cli/common.ts"
import type { Gesture } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"

export const commandsOf = (need: NeedItem) => [...need.request.options.map((o) => `/${o.id} (${oneLine(o.label)})`), "/quit (go on later)"].join(", ")

/** Undefined leaves the conversation waiting: `/quit`, or the end of the input. */
export async function chatAnswer(need: NeedItem, line: () => Promise<string | undefined>, out: (text: string) => void): Promise<Gesture | undefined> {
  const { options, chat } = need.request
  const at = { run: need.run, node: need.node, ...(need.index === undefined ? {} : { index: need.index }) }
  const commands = commandsOf(need)
  if (!chat) out(`${clean(need.request.prompt)}\n  answer with ${commands}; a message is read when the agent has finished`)
  if (chat?.turns === 0 && !chat.error) out(clean(need.request.prompt))
  if (chat && chat.turns < 2 && !chat.error && chat.draft === undefined) out(`  type a message, or ${commands}`)
  for (;;) {
    const text = (await line())?.trim()
    if (text === undefined || text === "/quit") return
    if (!text) continue
    if (!text.startsWith("/")) {
      if (!chat?.full || chat.draft !== undefined) return { type: "say", ...at, text }
      out(`no further reply can be asked for: ${commands}`)
      continue
    }
    const [name, ...note] = text.slice(1).split(" ")
    if (name === "retry" && chat?.error) return { type: "retry", run: need.run, node: need.node }
    if (options.some((o) => o.id === name)) return { type: "decide", ...at, choice: name!, note: note.join(" "), by: "owner" }
    out(`commands: ${commands}${chat?.error ? ", /retry" : ""}`)
  }
}
