// A refusal of the server, shown where it can be put right. Pure.
import type { InputSpec } from "../../../../src/flow/types.ts"

/** Puts a refusal of the server at its field, for `send`. One about something that is not on the form stays under it. */
export const atField = (specs: Record<string, InputSpec>, set: (errors: Record<string, string>) => void) => (field: string, message: string): boolean => {
  if (!Object.hasOwn(specs, field)) return false
  set({ [field]: message })
  return true
}
