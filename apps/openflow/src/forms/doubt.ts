// Values a machine read and was not sure of. Pure.
import type { InputSpec } from "../../../../src/flow/types.ts"
import type { FormValues } from "../model/inputs.ts"

/** The fields of a question that were read with doubt. A name that is no field of it is left out. */
export function doubtOf(request: { fields: Record<string, InputSpec> }): string[] {
  const named = (request as { uncertain?: unknown }).uncertain
  return Array.isArray(named) ? [...new Set(named)].filter((name): name is string => typeof name === "string" && Object.hasOwn(request.fields, name)) : []
}

/** Those still as the machine wrote them: a value the person changed is theirs. */
export const stillDoubted = (doubt: string[], start: FormValues, values: FormValues): string[] => doubt.filter((name) => values[name] === start[name])
