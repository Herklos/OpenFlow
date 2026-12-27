// GET /api/flow/privacy, /privacy/about?q= and /records/:id/forget. Reading only: forgetting is the `forget` gesture.
import { RECORD_ID } from "../records/fields.ts"
import { RecordError } from "../records/store.ts"
import { HttpError, ok, type Reply } from "../web/http.ts"
import { about } from "./about.ts"
import { describeForget } from "./forget.ts"
import { dueToDelete } from "./retention.ts"

export function handlePrivacy(root: string, parts: string[], query: URLSearchParams): Reply | undefined {
  const [head, id, tail] = parts
  if (head === "privacy" && parts.length === 1) return ok({ due: dueToDelete(root, new Date()) })
  if (head === "privacy" && id === "about" && parts.length === 2) {
    const text = (query.get("q") ?? "").slice(0, 200)
    try { return ok(about(root, text)) } catch (error) { throw new HttpError(400, "bad_query", `${(error as Error).message}.`) }
  }
  if (head !== "records" || tail !== "forget" || parts.length !== 3) return
  if (!RECORD_ID.test(id!)) throw new HttpError(404, "unknown_record", "No such record.")
  try { return ok(describeForget(root, id!, false, query.get("linked") === "1")) } catch (error) {
    if (!(error instanceof RecordError)) throw error
    throw new HttpError(error.code === "unknown_record" || error.code === "unknown_kind" ? 404 : 422, error.code, error.message)
  }
}
