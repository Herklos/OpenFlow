import type { StreamEvent } from "../../../../src/flow/web/contract.ts"

/** Revision counters: a screen refetches when the counter it watches moves. */
export type LiveState = {
  connection: "connecting" | "open" | "polling" | "denied"
  all: number
  flows: number
  runs: number
  records: number
  evals: number
  run: Record<string, number>
  host: boolean | null
}

export type LiveAction =
  | { type: "event"; event: StreamEvent }
  | { type: "connection"; connection: LiveState["connection"] }
  | { type: "poll" }

export const initialLive: LiveState = { connection: "connecting", all: 0, flows: 0, runs: 0, records: 0, evals: 0, run: {}, host: null }

export function liveReducer(state: LiveState, action: LiveAction): LiveState {
  if (action.type === "connection") return state.connection === action.connection ? state : { ...state, connection: action.connection }
  if (action.type === "poll") return { ...state, all: state.all + 1 }
  const event = action.event
  if (event.type === "hello") return { ...state, connection: "open", all: state.all + 1 }
  if (event.type === "flows") return { ...state, flows: state.flows + 1 }
  if (event.type === "records") return { ...state, records: state.records + 1 }
  if (event.type === "eval") return { ...state, evals: state.evals + 1 }
  if (event.type === "host") return { ...state, host: event.running, all: state.all + 1 }
  if (event.type === "run") return { ...state, runs: state.runs + 1, run: { ...state.run, [event.id]: (state.run[event.id] ?? 0) + 1 } }
  return state
}

/** An SSE frame (event name = type, data = JSON) as a stream event, or null when it is not one. */
export function decodeStreamEvent(name: string | undefined, data: string | undefined): StreamEvent | null {
  let body: Record<string, unknown> = {}
  if (data) {
    try {
      const parsed = JSON.parse(data) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>
    } catch { return null }
  }
  const type = name ?? body.type
  if (type === "hello" || type === "flows" || type === "records") return { type }
  if (type === "eval" && typeof body.name === "string") return { type, name: body.name, running: body.running === true, done: Number(body.done) || 0, total: Number(body.total) || 0, spent_usd: Number(body.spent_usd) || 0 }
  if (type === "host") return typeof body.running === "boolean" ? { type, running: body.running } : null
  if (type === "run" && typeof body.id === "string") return { type, id: body.id, seq: Number(body.seq) || 0, status: body.status as never }
  return null
}

export const runKey = (state: LiveState, id: string): string => `${state.all}.${state.run[id] ?? 0}`
export const flowsKey = (state: LiveState): string => `${state.all}.${state.flows}.${state.runs}`
export const recordsKey = (state: LiveState): string => `${state.all}.${state.records}`
export const evalsKey = (state: LiveState): string => `${flowsKey(state)}.${state.evals}`
export const runsKey = (state: LiveState): string => `${state.all}.${state.runs}`
