// What merge and duplicates tell commands and the page. Types only: the web contract re-exports them.
import type { Json } from "../../types.ts"

/** `from`: whose value stays. */
export type MergeRow = { name: string; keep: Json; gone: Json; stays: Json; from: "keep" | "gone" }

export type MergePlan = {
  kind: string
  keep: { id: string; title: string }
  gone: { id: string; title: string }
  fields: MergeRow[]
  /** Records that point at the one that goes, and will point at the kept one. */
  links: { id: string; kind: string; field: string }[]
  /** Entries of the history that move over. */
  history: number
}

export type MergePlanPayload = MergePlan & { plan: string }

export type Duplicate = { kind: string; keep: { id: string; title: string }; gone: { id: string; title: string }; same: ("email" | "phone" | "name")[] }

/** GET /api/flow/records/duplicates */
export type DuplicatesPayload = { pairs: Duplicate[] }
