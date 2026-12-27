// The log of an agent step as what it said and did. The engine writes one `[text]`, `[tool]` or `[status]` per event.
// The words are a model's: they are only ever shown as text.
import type { Json, Usage } from "../../../../../src/flow/types.ts"

export type LogEntry = { kind: "text" | "tool" | "status"; text: string }

const PREFIX = /^\[(text|tool|status)\] ?(.*)$/

const USED = /^usage (\d+) (\d+) ([\d.e+-]+)$/
const AGAIN = /^call refused, try (\S+) at (\S+): (.*)$/s

/** What the agent has used so far in this attempt, from the last such note. */
export function usedSoFar(log: string): Usage | undefined {
  const at = log.lastIndexOf("[status] usage ")
  // Attempts share one log, and each opens a session: what an earlier one used is not of this one.
  if (at < log.lastIndexOf("[status] session\n")) return
  const found = at < 0 ? null : USED.exec(log.slice(at + 9).split("\n")[0]!)
  return found ? { input_tokens: Number(found[1]), output_tokens: Number(found[2]), cost_usd: Number(found[3]) } : undefined
}

/** The provider refused the last call and it is made again at `at`. Anything after it means that it went through. */
export function callRefused(log: string): { at: number; n: string; why: string } | undefined {
  const last = log.trimEnd().split("\n").pop() ?? ""
  const found = last.startsWith("[status] ") ? AGAIN.exec(last.slice(9)) : null
  return found ? { n: found[1]!, at: Date.parse(found[2]!), why: found[3]! } : undefined
}

/** What the engine notes in passing, as a person would say it. Empty when it says nothing to a reader. */
function noted(text: string): string {
  if (!text || USED.test(text)) return ""
  const again = AGAIN.exec(text)
  if (again) return `The provider refused the call: ${again[3]}`
  const moved = /^(\S+) failed \((.*)\), trying (\S+)$/s.exec(text)
  if (moved) return `${moved[1]} failed: ${moved[2]!.replace(/\.$/, "")}. Went on with ${moved[3]}.`
  const refused = /^permission refused: ?(.*)$/.exec(text)
  if (refused) return `Not allowed${refused[1] ? `: ${refused[1]}` : ""}. Nobody can approve during a run.`
  if (text === "question refused") return "It asked a question. Nobody can answer during a run, so it went on."
  return text.replace(/^./, (c) => c.toUpperCase())
}

/** Null when the text has no such lines, as the log of a script has not. */
export function agentLog(log: string): LogEntry[] | null {
  const out: LogEntry[] = []
  let known = false
  for (const line of log.split("\n")) {
    const found = PREFIX.exec(line)
    if (found) {
      known = true
      out.push({ kind: found[1] as LogEntry["kind"], text: found[2]! })
    } else if (known) out[out.length - 1]!.text += `\n${line}`
    // What stands before the first known line is the rest of one that was cut off.
  }
  if (!known) return null
  let sessions = 0
  const words = ({ kind, text }: LogEntry) => (kind !== "status" ? text.trim() : text.trim() === "session" ? (sessions++ ? "Started again." : "") : noted(text.trim()))
  return out.map((e) => ({ ...e, text: words(e) })).filter((e) => e.text)
}

/** The JSON that a step with an output contract ends its reply with: the page shows it as the output. */
export function withoutAnswer(text: string): string {
  return text.replace(/(^|\n)\s*```(?:json)?\s*\n\s*[[{][\s\S]*[\]}]\s*\n```\s*$/, "").trim()
}

/** Whether a finished agent did more than give the answer its output shows. */
export function agentAdds(entries: LogEntry[], output: Json): boolean {
  if (entries.some((e) => e.kind !== "text")) return true
  const said = entries.map((e) => withoutAnswer(e.text)).filter(Boolean)
  const text = output && typeof output === "object" && !Array.isArray(output) && typeof output.text === "string" ? output.text.trim() : undefined
  return said.length > 0 && !(text !== undefined && said.length === 1 && said[0] === text)
}

/** Several tools in a row are one line of the list, however many there were. */
export type LogGroup = { kind: "text" | "status"; text: string; /** The same note, several times in a row. */ times?: number } | { kind: "tools"; calls: string[] }

export function grouped(entries: LogEntry[]): LogGroup[] {
  const out: LogGroup[] = []
  for (const { kind, text } of entries) {
    const last = out[out.length - 1]
    if (kind === "status" && last?.kind === "status" && last.text === text) last.times = (last.times ?? 1) + 1
    else if (kind !== "tool") out.push({ kind, text })
    else if (last?.kind === "tools") last.calls.push(text)
    else out.push({ kind: "tools", calls: [text] })
  }
  return out
}

/** `shell npm test` as the tool and what it was given. */
export function callParts(call: string): { tool: string; what: string } {
  const at = call.indexOf(" ")
  return at < 0 ? { tool: call, what: "" } : { tool: call.slice(0, at), what: call.slice(at + 1) }
}
