// `records merge`: what each of two records holds, what stays, and which links are turned. Reading only.
import { createHash } from "node:crypto"
import { equal } from "../../def/expr-eval.ts"
import type { Json, KindDef, LoadedKind } from "../../types.ts"
import { isNothing, linksOf, RECORD_ID } from "../fields.ts"
import { loadKinds } from "../kinds.ts"
import { backlinks } from "../links.ts"
import { readLog } from "../log.ts"
import { fit, kindOfId, readRecordFile, recordPath, RecordError, relativeFile, type StoredRecord } from "../store.ts"
import { followed } from "./merged.ts"
import type { MergePlan, MergePlanPayload, MergeRow } from "./types.ts"

export type { MergePlan, MergePlanPayload, MergeRow }

export type Pair = { def: KindDef; kinds: LoadedKind[]; keep: StoredRecord; gone: StoredRecord }

function read(root: string, def: KindDef, id: string): StoredRecord {
  const file = readRecordFile(recordPath(root, def.name, id))
  if (!file) {
    const into = followed(root, id, (one) => !!readRecordFile(recordPath(root, def.name, one)))
    throw new RecordError("unknown_record", into === id ? `no record ${id}` : `${id} was already merged into ${into}`)
  }
  const found = "parts" in file ? fit(def, id, file.parts, file.hash).record : undefined
  if (!found || found.broken) throw new RecordError("invalid_record", `${relativeFile(def.name, id)} does not fit its kind: repair it first (openflow records check)`)
  return found
}

export function pair(root: string, keepId: string, goneId: string): Pair {
  for (const id of [keepId, goneId]) if (!RECORD_ID.test(id)) throw new RecordError("unknown_record", `not a record id: ${JSON.stringify(id.slice(0, 80))} (an id looks like INV-1)`)
  if (keepId === goneId) throw new RecordError("same_record", `${keepId} is one record: give two ids`)
  const kinds = loadKinds(root)
  const def = kindOfId(kinds, keepId)
  const other = kindOfId(kinds, goneId)
  if (def.name !== other.name) throw new RecordError("two_kinds", `${keepId} is a ${def.name} and ${goneId} a ${other.name}: two kinds can not be merged`)
  return { def, kinds, keep: read(root, def, keepId), gone: read(root, def, goneId) }
}

/** A value of the merged record: links to the record that goes lead to the kept one, and none to itself. */
export function turned({ def, keep, gone }: Pair, name: string, value: Json): Json {
  const spec = def.fields[name]
  if (spec?.type !== "link" || spec.kind !== def.name || isNothing(value)) return value
  const rest = [...new Set(linksOf(spec, value).map((id) => (id === gone.id ? keep.id : id)).filter((id) => id !== keep.id))]
  if (rest.length) return Array.isArray(value) ? rest : rest[0]!
  return spec.required ? (Array.isArray(value) ? [keep.id] : keep.id) : null
}

function rows(both: Pair): MergeRow[] {
  const { def, keep, gone } = both
  const out: MergeRow[] = []
  for (const name of ["title", "status", ...Object.keys(def.fields), "body"]) {
    const own = name === "title" || name === "status" || name === "body"
    const [a, b] = [keep, gone].map((r) => (own ? r[name] : turned(both, name, r.fields[name] ?? null)))
    if (isNothing(a) && isNothing(b)) continue
    const filled = isNothing(a)
    out.push({ name, keep: own ? a! : keep.fields[name] ?? null, gone: own ? b! : gone.fields[name] ?? null, stays: filled ? b! : a!, from: filled ? "gone" : "keep" })
  }
  return out
}

export const differs = (row: MergeRow) => !isNothing(row.gone) && !equal(row.gone, row.stays)

export function planOf(root: string, both: Pair): MergePlanPayload {
  const { def, kinds, keep, gone } = both
  const plan: MergePlan = {
    kind: def.name,
    keep: { id: keep.id, title: keep.title },
    gone: { id: gone.id, title: gone.title },
    fields: rows(both),
    links: backlinks(root, kinds, def.name, gone.id).filter((l) => l.id !== gone.id && l.id !== keep.id).map(({ id, kind, field }) => ({ id, kind, field })),
    history: readLog(root, def.name, gone.id).entries.filter((e) => e.type !== "created" && e.type !== "joined").length,
  }
  const agreed = [keep.hash, gone.hash, plan.fields, plan.links, plan.history]
  return { ...plan, plan: createHash("sha256").update(JSON.stringify(agreed)).digest("hex") }
}

export const planMerge = (root: string, keepId: string, goneId: string): MergePlanPayload => planOf(root, pair(root, keepId, goneId))
