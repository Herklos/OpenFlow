// GET /api/flow/records/duplicates?kind= and /records/:keep/merge?with=. Reading only: merging is the `merge` gesture.
import { RECORD_ID } from "../fields.ts"
import { loadKinds } from "../kinds.ts"
import { RecordError } from "../store.ts"
import { HttpError, ok, type Reply } from "../../web/http.ts"
import { duplicates } from "./duplicates.ts"
import { planMerge } from "./plan.ts"
import type { DuplicatesPayload } from "./types.ts"

export function handleMerge(root: string, parts: string[], query: URLSearchParams): Reply | undefined {
  const [head, id, tail] = parts
  const listing = head === "records" && id === "duplicates" && parts.length === 2
  if (!listing && !(head === "records" && tail === "merge" && parts.length === 3)) return
  try {
    if (listing) return ok({ pairs: duplicates(root, loadKinds(root), query.get("kind") || undefined) } satisfies DuplicatesPayload)
    const gone = query.get("with") ?? ""
    if (!RECORD_ID.test(id!) || !RECORD_ID.test(gone)) throw new HttpError(404, "unknown_record", "No such record.")
    return ok(planMerge(root, id!, gone))
  } catch (error) {
    if (!(error instanceof RecordError)) throw error
    throw new HttpError(error.code === "unknown_record" || error.code === "unknown_kind" ? 404 : 422, error.code, error.message)
  }
}
