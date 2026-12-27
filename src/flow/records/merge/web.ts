// GET /api/flow/records/duplicates?kind=, /records/like?kind= and /records/:keep/merge?with=. Reading only: merging is the `merge` gesture.
import { RECORD_ID } from "../fields.ts"
import { loadKinds } from "../kinds.ts"
import { RecordError } from "../store.ts"
import { HttpError, ok, type Reply } from "../../web/http.ts"
import { duplicates, ignoredPairs } from "./duplicates.ts"
import { matchRecords } from "./match.ts"
import { planMerge } from "./plan.ts"
import type { DuplicatesPayload, LikePayload } from "./types.ts"

export function handleMerge(root: string, parts: string[], query: URLSearchParams): Reply | undefined {
  const [head, id, tail] = parts
  const listing = head === "records" && id === "duplicates" && parts.length === 2
  const like = head === "records" && id === "like" && parts.length === 2
  if (!listing && !like && !(head === "records" && tail === "merge" && parts.length === 3)) return
  try {
    const kinds = loadKinds(root)
    const kind = query.get("kind") || undefined
    if (listing) return ok({ pairs: duplicates(root, kinds, kind), ignored: ignoredPairs(root, kinds, kind) } satisfies DuplicatesPayload)
    const given = (name: string) => query.get(name) || undefined
    if (like) return ok({ matches: matchRecords(root, kinds, kind ?? "contact", { email: given("email"), phone: given("phone"), name: given("name") }) } satisfies LikePayload)
    const gone = query.get("with") ?? ""
    if (!RECORD_ID.test(id!) || !RECORD_ID.test(gone)) throw new HttpError(404, "unknown_record", "No such record.")
    return ok(planMerge(root, id!, gone))
  } catch (error) {
    if (!(error instanceof RecordError)) throw error
    throw new HttpError(error.code === "unknown_record" || error.code === "unknown_kind" ? 404 : 422, error.code, error.message)
  }
}
