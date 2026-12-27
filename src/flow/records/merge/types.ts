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
/** `ignored`: pairs said to be two, not asked about while neither changes. */
export type DuplicatesPayload = { pairs: Duplicate[]; ignored: Duplicate[] }

/** GET /api/flow/records/like?kind=&email=&phone=&name= : who of `kind` this may be about, best first. */
export type LikePayload = { matches: { id: string; title: string; same: Duplicate["same"]; label: string }[] }
