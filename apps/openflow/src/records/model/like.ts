// Someone who may be on record already, while a new record or a request about them is typed. Pure.
import type { FieldSpec, Json } from "../../../../../src/flow/types.ts"
import type { FormValues } from "../../model/inputs.ts"

export type Like = { id: string; title: string; same: ("email" | "phone" | "name")[] }
/** GET /api/flow/records/like */
export type LikePayload = { found: Like[] }
export type Who = { email?: string; phone?: string; name?: string }

const EMAIL = /^\S+@\S+\.\S+$/

/** Who a form is about: its field of format `email`, and the ones called email, phone and name. Something half typed is not looked for. */
export function whoIs(specs: Record<string, object>, values: FormValues, title = ""): Who {
  const text = (name: string) => (Object.hasOwn(specs, name) && typeof values[name] === "string" ? (values[name] as string).trim() : "")
  const mail = Object.hasOwn(specs, "email") ? "email" : Object.entries(specs).find(([, spec]) => (spec as { format?: string }).format === "email")?.[0]
  const email = mail ? text(mail) : ""
  const phone = text("phone")
  const name = text("name") || title.trim()
  return {
    ...(EMAIL.test(email) ? { email } : {}),
    ...(phone.replace(/\D/g, "").length >= 6 ? { phone } : {}),
    ...(name.length >= 3 ? { name } : {}),
  }
}

export const known = (who: Who): boolean => Object.keys(who).length > 0

/** Links and inputs that offer who is found: `like: true`, and one record. */
export const offers = (spec: FieldSpec | object): spec is { kind: string } => {
  const { like, kind, many } = spec as { like?: Json; kind?: string; many?: boolean }
  return like === true && Boolean(kind) && !many
}
