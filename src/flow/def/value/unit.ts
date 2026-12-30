// `unit_from` on a number field: another field of the same record says the unit. Amounts in several units are never added together.
import type { FieldSpec, Json, KindDef, Look } from "../../types.ts"
import { didYouMean } from "../functions/suggest.ts"

type Fields = Record<string, Json>
/** Not the class itself: the web page reads this file too, and that one reads files. */
type Problems = { error(path: string, message: string): void; warn(path: string, message: string): void }

const named = (spec: FieldSpec | undefined): string | undefined => (spec && spec.type !== "link" ? spec.unit_from : undefined)

/** `usd` and `USD` are one currency, and `€` is EUR: a model reads them off a page as they are printed. */
export function currencyOf(value: Json | undefined): string {
  const text = typeof value === "string" ? value.trim() : ""
  return text === "€" ? "EUR" : /^[A-Za-z]{3}$/.test(text) ? text.toUpperCase() : text.slice(0, 20)
}

/** The unit of a field in one record: what the record says, else the field's own. */
export function unitOf(spec: FieldSpec | undefined, fields: Fields): string | undefined {
  if (!spec || spec.type === "link") return
  const from = named(spec)
  const value = from === undefined ? null : fields[from] ?? null
  return (spec.format === "money" ? currencyOf(value) : typeof value === "string" ? value.trim() : "") || spec.unit
}

/** How a field looks in one record. */
export function lookIn<T extends Look>(spec: T, fields: Fields): T {
  const unit = unitOf(spec as unknown as FieldSpec, fields)
  return unit === spec.unit ? spec : { ...spec, unit }
}

/** The records apart by the unit of a field: the field's own first, then the most used. One group when they all say the same. */
export function byUnit<R extends { fields: Fields }>(def: KindDef, name: string, records: R[]): { unit?: string; records: R[] }[] {
  const spec = def.fields[name]
  const own = spec && spec.type !== "link" ? spec.unit : undefined
  const found = new Map<string | undefined, R[]>()
  if (named(spec) !== undefined) {
    for (const record of records) {
      if (typeof record.fields[name] !== "number") continue
      const unit = unitOf(spec, record.fields)
      const group = found.get(unit)
      if (group) group.push(record)
      else found.set(unit, [record])
    }
  }
  if (!found.size) return [{ ...(own ? { unit: own } : {}), records }]
  return [...found].map(([unit, list]) => ({ ...(unit ? { unit } : {}), records: list }))
    .sort((a, b) => Number(b.unit === own) - Number(a.unit === own) || b.records.length - a.records.length || (a.unit ?? "").localeCompare(b.unit ?? ""))
}

/** The other way round of `unitOf`, for a `where`: the records that are not in one of these units. */
export const notIn = (from: string, units: string[]): string => `!(upper(trim(or(record.${from}, ""))) in ${JSON.stringify(units.map((unit) => unit.toUpperCase()))})`

export function checkUnits(problems: Problems, def: KindDef) {
  const texts = Object.entries(def.fields).flatMap(([name, spec]) => (spec.type === "string" ? [name] : []))
  for (const [name, spec] of Object.entries(def.fields)) {
    if (spec.type === "link") continue
    const at = `fields.${name}.unit_from`
    if (spec.unit_from !== undefined) {
      if (spec.type !== "number") problems.error(at, "only goes with `type: number`")
      else if (!texts.includes(spec.unit_from)) problems.error(at, `names no text field of this kind${didYouMean(spec.unit_from, texts)}`)
    } else if (spec.format === "money" && texts.includes("currency")) {
      problems.warn(`fields.${name}`, "this kind has a field `currency`, and totals would add its currencies together: add `unit_from: currency`, or rename that field if it says something else")
    }
  }
}
