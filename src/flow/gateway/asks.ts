// The run's side of a grant: what goes into the journal, and the questions about writes.
import { jobKey, type Host, type Live, type Position } from "../run/live.ts"
import type { HumanRequest, Json } from "../types.ts"
import type { GrantJournal, ToolCall } from "./grant.ts"

type Answer = { allow: boolean; note?: string }

/** Hands a person's answer to the attempt that waits for it. */
export function answer(live: Live, at: Position, allow: boolean, note?: string): void {
  const key = jobKey(at)
  const waiting = live.asks?.get(key)
  live.asks?.delete(key)
  waiting?.({ allow, ...(note ? { note } : {}) })
}

function request(node: string, call: NonNullable<HumanRequest["call"]>, since: string): HumanRequest {
  return {
    kind: "tool", since, fields: {}, call,
    prompt: `The agent of "${node}" wants to call ${call.tool} on ${call.connection}, which writes, with:\n\n${JSON.stringify(call.arguments, null, 2).replace(/^/gm, "    ")}`,
    options: [{ id: "allow", label: "Allow this call" }, { id: "refuse", label: "Refuse it" }],
  }
}

export function journalHooks(host: Host, live: Live, at: Position, signal: AbortSignal): GrantJournal {
  // A journal that closed, or an attempt that moved on, takes no further line.
  const current = () => !signal.aborted && live.fold.nodes[at.node]?.units[at.index === undefined ? "" : String(at.index)]?.attempts === at.attempt
  const write = (type: string, data: Record<string, unknown>) => {
    if (!current()) throw new Error("the attempt has ended")
    host.emit(live, type, { ...at, ...data })
  }
  const dry = host.options.dry
  const declared = live.fold.run.def.nodes.find((n) => n.id === at.node)
  return {
    ...(dry && declared ? { withheld: (call) => dry.noteCall(declared, `${call.tool} on ${call.connection}`, call.arguments, at.index) } : {}),
    sending: (call: ToolCall) => write("write_sent", call),
    called: (call) => { if (current()) host.emit(live, "tool_called", { ...at, ...call }) },
    ask(call, gone) {
      return new Promise<Answer>((resolve, reject) => {
        gone.throwIfAborted()
        const key = jobKey(at)
        const withdraw = () => {
          if (!live.asks?.delete(key)) return
          if (current()) {
            host.emit(live, "node_decided", { ...at, choice: "refuse", note: "the agent stopped waiting", fields: {}, by: "gateway" })
            host.poke()
          }
          reject(new Error("the question was withdrawn"))
        }
        live.asks ??= new Map()
        live.asks.set(key, (given) => {
          gone.removeEventListener("abort", withdraw)
          resolve(given)
        })
        gone.addEventListener("abort", withdraw, { once: true })
        write("node_waiting", { request: request(at.node, call, host.now().toISOString()) })
        host.poke()
      })
    },
  }
}
