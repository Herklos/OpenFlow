// Values a machine read and was not sure of. Pure.
import type { HumanRequest } from "../../../../src/flow/types.ts"
import type { FormValues } from "../model/inputs.ts"

/** The fields of a question that were read with doubt. A name that is no field of it is left out. */
export function doubtOf(request: Pick<HumanRequest, "fields" | "uncertain">): string[] {
  return (request.uncertain ?? []).filter((name) => Object.hasOwn(request.fields, name))
}

/** Those still as the machine wrote them: a value the person changed is theirs. */
export const stillDoubted = (doubt: string[], start: FormValues, values: FormValues): string[] => doubt.filter((name) => values[name] === start[name])
