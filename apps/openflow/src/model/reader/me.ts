// Who reads the page, as they said it: requests and records in their name come first. It is not a sign-in.
import type { KindDef } from "../../../../../src/flow/types.ts"

/** One name, or several with commas: "Kim, finance" is a person who also answers for a team. */
export const namesOf = (me: string): string[] => [...new Set(me.split(",").map((name) => name.trim().toLowerCase()).filter(Boolean))]

export const isMine = (who: string | undefined, me: string): boolean => {
  const names = namesOf(me)
  return Boolean(names.length && who?.split(",").some((one) => names.includes(one.trim().toLowerCase())))
}

/** What is for the reader first, the rest in the order it was. */
export const mineFirst = <T>(list: T[], mine: (item: T) => boolean): T[] => [...list.filter(mine), ...list.filter((item) => !mine(item))]

/** Field names that say who a record is for. "notice_by" is a day, so `format` rules a field out. */
const WHO = /(^|_)(owner|assignee|lead|who|approver|reviewer|responsible|auditor|editor|recruiter|manager|holder|coordinator)$|^(assigned_to|requester|decided_by|reviewed_by|approved_by|judged_by)$/

export const whoFields = (kind: Pick<KindDef, "fields">): string[] =>
  Object.entries(kind.fields).filter(([name, spec]) => spec.type === "string" && !spec.format && !spec.enum && WHO.test(name)).map(([name]) => name)

/** The records in the reader's name, as an expression the server takes. Undefined when the kind has no such field. */
export function mineWhere(kind: Pick<KindDef, "fields">, me: string): string | undefined {
  const names = namesOf(me)
  const fields = whoFields(kind)
  if (!names.length || !fields.length) return
  return `(${fields.flatMap((field) => names.map((name) => `(record.${field} != null && lower(trim(record.${field})) == ${JSON.stringify(name)})`)).join(" || ")})`
}
