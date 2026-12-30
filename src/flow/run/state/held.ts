// Why a step that is due has not started: folded from `node_held`, and said in words.
import type { Awaits, Held, HeldWhy } from "../../types.ts"
import type { NodeMeta } from "../fold.ts"

/** One event per node and reason in a visit: two hundred waiting items say it once. */
export const heldKey = (why: HeldWhy, of?: string) => `${why}:${of ?? ""}`

export function foldHeld(meta: NodeMeta, data: { why: HeldWhy; for?: string }, ts: string) {
  meta.held = { why: data.why, ...(data.for === undefined ? {} : { for: data.for }), since: ts }
  meta.told = [...(meta.told ?? []), heldKey(data.why, data.for)]
}

export const awaitsWords = ({ what, until, problem }: Pick<Awaits, "what" | "until" | "problem">): string =>
  `waits for ${what}${until ? `, until ${until.slice(0, 16).replace("T", " ")} UTC` : ""}${problem ? `; it cannot be looked for: ${problem}` : ""}`

export function heldWords({ why, for: of }: Pick<Held, "why" | "for">): string {
  const many = (one: string, more: string) => (of === "1" ? `1 ${one}` : `${of} ${more}`)
  if (why === "slots") return `waits for a place: ${many("script or agent runs", "scripts and agents run")} at once (max_executions)`
  if (why === "flow_slots") return `waits for a place: this run does ${many("step", "steps")} at a time (concurrency of the flow)`
  if (why === "runs") return `waits for a place: ${many("run is", "runs are")} at work at once (max_runs)`
  if (why === "provider") return `waits: provider ${of} is suspended`
  if (why === "paused") return "held: the run is paused"
  // Said here, not by `limits`: the page builds from this file and can not read what reads disks.
  const [kind, ...name] = (of ?? "all").split(":")
  return `waits for a running attempt to end: the daily limit${name.length ? ` of ${kind} ${name.join(":")}` : ""} has no room beside it`
}
