// `min` and `max` on a number field. Checked where a value is written or answered, never where a record is read: one
// that was already outside stays usable.
import type { InputSpec, Json, ShareOf } from "../../types.ts"

export type Limits = Pick<InputSpec, "min" | "max">

/** Why a number is outside, as "must be at least 0, not -1". */
export function limitProblem(spec: object, value: Json | undefined): string | undefined {
  const { min, max } = spec as Limits
  if (typeof value !== "number") return
  if (min !== undefined && value < min) return `must be at least ${min}, not ${value}`
  if (max !== undefined && value > max) return `must be at most ${max}, not ${value}`
}

export function addProblem(id: string, name: string, spec: object, held: number, amount: number, result: number): string | undefined {
  if (result === held || !limitProblem(spec, result)) return
  const { min, max } = spec as Limits
  const bound = min !== undefined && result < min ? `below the minimum ${min}` : `above the maximum ${max}`
  return `${id}: "${name}" holds ${held}, and adding ${amount} would give ${result}, which is ${bound}. Nothing was changed.`
}

/** ", 0 to 10", for where a field is listed or asked for. */
export function limitNote(spec: object): string {
  const { min, max, share_of: share } = spec as Limits & { share_of?: ShareOf }
  const shared = share ? `, a share of "${share.field}" of its ${share.link}` : ""
  if (min === undefined) return `${max === undefined ? "" : `, at most ${max}`}${shared}`
  return `${max === undefined ? `, at least ${min}` : `, ${min} to ${max}`}${shared}`
}
