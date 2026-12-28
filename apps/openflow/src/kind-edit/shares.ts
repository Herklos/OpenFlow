// Which numbers of which linked records a number can be a share of. Pure.
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { plainName } from "../data/format.ts"
import { titleOf, type Field } from "./model.ts"

type Kinds = KindsPayload["kinds"]
export type Named = { name: string; title: string }

/** The numbers a record of a kind holds. */
export function numbersOf(kind: string | undefined, kinds: Kinds): Named[] {
  const fields = kinds.find((k) => k.name === kind)?.def?.fields ?? {}
  return Object.entries(fields).flatMap(([name, spec]) => (spec.type === "number" ? [{ name, title: spec.title ?? plainName(name) }] : []))
}

/** Links to one record of a kind that holds a number. */
export const linksOf = (fields: Field[], kinds: Kinds): (Named & { kind: string })[] =>
  fields.flatMap((f) => (f.spec.type === "link" && f.spec.many !== true && numbersOf(String(f.spec.kind), kinds).length ? [{ name: f.name, title: titleOf(f), kind: String(f.spec.kind) }] : []))
