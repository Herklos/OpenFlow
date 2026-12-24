// Two or more values of one shape, set out field by field. Pure.
import type { Json, Look, OutputSchema } from "../../../../src/flow/types.ts"
import { plainName } from "./format.ts"
import { isObj } from "./shape.ts"

export type CompareRow = { name: string; title: string; look?: Look; schema?: OutputSchema; /** One per side; undefined where a side has none. */ values: (Json | undefined)[]; same: boolean }

/** Objects are the same whatever order their keys were written in. */
export const sameJson = (a: Json | undefined, b: Json | undefined): boolean => canonical(a) === canonical(b)
const canonical = (value: Json | undefined): string =>
  JSON.stringify(value, (_, part) => (isObj(part) ? Object.fromEntries(Object.entries(part).sort(([x], [y]) => (x < y ? -1 : 1))) : part)) ?? ""

/** A row per field, in the schema's order and then as written. Values that are not all objects make one row. */
export function compareRows(sides: (Json | undefined)[], schema?: OutputSchema): CompareRow[] {
  const row = (name: string, title: string, part: OutputSchema | undefined, values: (Json | undefined)[]): CompareRow =>
    ({ name, title, look: part, schema: part, values, same: values.every((value) => sameJson(value, values[0])) })
  const given = sides.filter((side) => side !== undefined)
  if (!given.length || !given.every(isObj)) return [row("", schema?.title ?? "Answer", schema, sides)]
  const declared = schema?.properties ?? {}
  const found = [...new Set(given.flatMap((side) => Object.keys(side)))]
  const names = [...Object.keys(declared).filter((name) => found.includes(name)), ...found.filter((name) => !Object.hasOwn(declared, name))]
  return names.map((name) => {
    const part = Object.hasOwn(declared, name) ? declared[name] : undefined
    return row(name, part?.title ?? plainName(name), part, sides.map((side) => (isObj(side) && Object.hasOwn(side, name) ? side[name] : undefined)))
  })
}

/** A, B, C. */
export const sideLetter = (at: number): string => String.fromCharCode(65 + at)
