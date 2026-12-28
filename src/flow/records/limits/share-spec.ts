// `share_of` as written in a kind file, and whether the fields it names are there.
import { at, didYouMean, knownKeys, Reader, type Problems } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { InputSpec, Json, KindDef, ShareOf } from "../../types.ts"

export function shareOf(problems: Problems, where: string, type: InputSpec["type"], raw: Json): ShareOf | undefined {
  if (type !== "number") return void problems.error(where, "only goes with `type: number`")
  if (!isObject(raw)) return void problems.error(where, "must be a map such as {link: sitting, field: places, except: [cancelled]}")
  knownKeys(problems, where, raw, ["link", "field", "except"])
  const reader = new Reader(problems, where, raw)
  const link = reader.string("link")
  if (link === undefined) problems.error(at(where, "link"), "is required: the link field of this kind that leads to the record that holds the limit")
  const field = reader.string("field")
  if (field === undefined) problems.error(at(where, "field"), "is required: the number field of the linked record that is the limit")
  const except = reader.strings("except")
  return link === undefined || field === undefined ? undefined : { link, field, ...(except ? { except } : {}) }
}

const shares = (def: KindDef) => Object.entries(def.fields).flatMap(([name, spec]) => (spec.type !== "link" && spec.share_of ? [{ name, share: spec.share_of }] : []))

/** What can be told from the kind alone. */
export function checkShares(problems: Problems, def: KindDef) {
  const statuses = def.statuses.map((s) => s.id)
  for (const { name, share } of shares(def)) {
    const where = `fields.${name}.share_of`
    const link = Object.hasOwn(def.fields, share.link) ? def.fields[share.link]! : undefined
    if (link?.type !== "link" || link.many) {
      const links = Object.entries(def.fields).flatMap(([key, spec]) => (spec.type === "link" && !spec.many ? [key] : []))
      problems.error(at(where, "link"), `names no link field of one record in this kind${didYouMean(share.link, links)}: add \`${share.link}: { type: link, kind: <kind> }\``)
    }
    for (const status of share.except ?? []) if (!statuses.includes(status)) problems.error(at(where, "except"), `"${status}" is not a status of ${def.name}${didYouMean(status, statuses)}`)
  }
}

/** The field of the linked kind, once every kind is read. */
export function checkShareTargets(all: { problems: Problems; def?: KindDef }[]) {
  for (const { problems, def } of all) {
    if (!def) continue
    for (const { name, share } of shares(def)) {
      const link = Object.hasOwn(def.fields, share.link) ? def.fields[share.link]! : undefined
      const linked = link?.type === "link" ? all.find((one) => one.def?.name === link.kind)?.def : undefined
      if (!linked || (Object.hasOwn(linked.fields, share.field) && linked.fields[share.field]!.type === "number")) continue
      const numbers = Object.entries(linked.fields).flatMap(([key, spec]) => (spec.type === "number" ? [key] : []))
      problems.error(`fields.${name}.share_of.field`, `kind "${linked.name}" has no number field "${share.field}"${didYouMean(share.field, numbers)}`)
    }
  }
}
