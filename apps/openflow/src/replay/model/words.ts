// What happened, in words. Names and notes come from the record and are only ever shown as text.
import type { FlowEvent } from "../../../../../src/flow/types.ts"
import { cutByCap } from "../../screens/model/waits.ts"

export function span(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  return h % 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${Math.floor(h / 24)} d`
}

const str = (v: unknown): string => (typeof v === "string" ? v : "")
const RUN_END: Record<string, string> = { succeeded: "the run succeeded", failed: "the run failed", cancelled: "the run was cancelled" }

/** The label of a person's choice at a stop, or undefined where the stop is not a person's to decide. */
export type ChoiceOf = (node: string, choice?: string) => string | undefined

/** What a part of a step is called: an item, or a proposal. */
export type PartOf = (node: string, index: number) => string

export function sentence(event: FlowEvent, titleOf: (node: string) => string, choiceOf: ChoiceOf = () => undefined, partOf: PartOf = (_, index) => `item ${index + 1}`): string {
  const d = event.data as Record<string, any>
  const who = d.node ? titleOf(str(d.node)) : "the run"
  const item = d.index === undefined || d.request?.picking ? who : `${who}, ${partOf(str(d.node), Number(d.index))},`
  switch (event.type) {
    case "run_created": return "the run was created"
    case "run_started": return "the run started"
    case "run_held": return d.why === "runs" ? "the run waits for its turn" : "the run waits for the one before it"
    case "run_paused": return "the run was paused"
    case "run_resumed": return "the run resumed"
    case "run_finished": return RUN_END[str(d.status)] ?? "the run ended"
    case "run_retried": return d.node ? `the run was retried from ${titleOf(str(d.node))}` : "the run was retried"
    case "node_started": return Number(d.visit) > 1 ? `${who} started again, visit ${Number(d.visit)}` : `${who} started`
    case "attempt_started": return Number(d.attempt) > 1 ? `${item} began attempt ${Number(d.attempt)}` : Number(d.visit) > 1 ? `${item} started again, visit ${Number(d.visit)}` : `${item} started`
    case "attempt_finished": return d.status === "succeeded" ? `${item} finished attempt ${Number(d.attempt)}` : cutByCap(d.error?.code) ? `${item} was stopped at a spending cap` : `${item} failed attempt ${Number(d.attempt)}`
    case "attempt_spent": return `the last cost of ${item.replace(/,$/, "")} arrived`
    case "node_held": return `${item} waits to start`
    case "node_reminded": return `a person was reminded of ${who}`
    case "tool_called": return `${item} used a tool`
    case "write_sent": return `${item} sent its request`
    case "chat_message": return d.by === "person" ? `a person wrote to ${who}` : `${who} answered`
    case "chat_ending": return `${who} writes down what was agreed`
    case "chat_retried": return `${who} tries to answer again`
    case "node_waiting": return d.awaits ? `${item} is waiting for ${str(d.awaits)}` : d.problem !== undefined ? (d.problem ? `${item} cannot look for what it waits for` : `${item} can look again`) : d.request ? `${item} is waiting for a person` : d.until ? `${item} is waiting on a timer` : d.child === false ? `${item} went on` : `${item} is waiting for its child run`
    case "node_decided": return `${who}: ${choiceOf(str(d.node), str(d.choice)) ?? str(d.choice)}`
    case "child_started": return `${item} started a child run`
    case "node_interrupted": return `${item} was interrupted`
    case "node_finished": {
      if (d.status === "failed") return `${who} failed`
      const chose = choiceOf(str(d.node), str(d.output?.choice) || undefined)
      return chose ? `${who}: ${chose}` : `${who} succeeded`
    }
    case "node_skipped": return `${who} was skipped`
    case "edges_resolved": return d.loop ? `${who} sent the work back` : d.exhausted ? `${who} ran out of loops` : `${who} passed the work on`
    default: return event.type
  }
}

/** A time position: 0:01, 12:30, 2:05:09. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, "0")
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

export const position = (start: number, time: number, end: number): string => `at ${clock(time - start)} of ${clock(end - start)}`
