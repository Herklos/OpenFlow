// A refusal of the server, shown where it can be put right. Pure.
import type { InputSpec } from "../../../../src/flow/types.ts"

/** The message starts with the name in files, which the field says already. */
export function besideField(field: string, message: string): string {
  const said = [`inputs.${field}: `, `field "${field}": `].find((start) => message.startsWith(start))
  if (!said) return message
  const rest = message.slice(said.length)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Puts a refusal of the server at its field, for `send`. One about something that is not on the form stays under it. */
export const atField = (specs: Record<string, InputSpec>, set: (errors: Record<string, string>) => void) => (field: string, message: string): boolean => {
  if (!Object.hasOwn(specs, field)) return false
  set({ [field]: besideField(field, message) })
  return true
}
