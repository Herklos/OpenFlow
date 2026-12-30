// POST /api/flow/records/import, in two steps: the plan, then the same request with `confirm` set to its token.
import { createHash } from "node:crypto"
import { writeRecord } from "../../cli/records/write.ts"
import type { RecordImportPayload } from "../../web/contract.ts"
import { HttpError, ok, type Reply } from "../../web/http.ts"
import { loadKinds } from "../kinds.ts"
import { pickKind, RecordError } from "../store.ts"
import { planImport } from "./plan.ts"
import { readImport } from "./read.ts"

const invalid = (message: string) => new HttpError(400, "invalid_body", message)

function request(body: Record<string, unknown>) {
  const { kind, text, format, map = {}, key, skip_invalid, confirm } = body
  if (typeof kind !== "string" || typeof text !== "string") throw invalid("Send `kind` and the file as `text`.")
  if (format !== "csv" && format !== "json") throw invalid("`format` is csv or json.")
  if (!map || typeof map !== "object" || Array.isArray(map) || !Object.values(map).every((v) => typeof v === "string")) throw invalid("`map` gives a field for a column name.")
  if (key !== undefined && typeof key !== "string") throw invalid("`key` must be a field name.")
  if (skip_invalid !== undefined && typeof skip_invalid !== "boolean") throw invalid("`skip_invalid` is true or false.")
  if (confirm !== undefined && typeof confirm !== "string") throw invalid("`confirm` is the token of the plan.")
  return { kind, text, format: format as "csv" | "json", map: map as Record<string, string>, key: key || undefined, skip_invalid: !!skip_invalid, confirm }
}

export async function importRecords(root: string, body: Record<string, unknown>, person?: string): Promise<Reply> {
  const asked = request(body)
  try {
    const kinds = loadKinds(root)
    const file = readImport(pickKind(kinds, asked.kind), asked.text, asked.format, asked.map)
    const rows = planImport({ root, kinds, kind: asked.kind, rows: file.rows, key: asked.key, delimiter: file.delimiter, column: file.columns[0]?.column })
      .map(({ values, ...row }) => row)
    // The token holds what was shown: when the file or the records moved on, it no longer matches.
    const token = createHash("sha256").update(JSON.stringify([asked.kind, asked.key, asked.skip_invalid, file.rows, rows])).digest("hex")
    const payload: RecordImportPayload = { kind: asked.kind, columns: file.columns, rows, token }
    if (asked.confirm === undefined) return ok(payload)
    if (asked.confirm !== token) throw new HttpError(409, "import_changed", "The file or the records changed since the plan was shown.", { next: "Look at the new plan, then confirm it." })
    const result = await writeRecord(root, { type: "import", kind: asked.kind, rows: file.rows, key: asked.key, skip_invalid: asked.skip_invalid, delimiter: file.delimiter, ...(person === undefined ? {} : { by: person }) })
    if (!result) return ok({ ...payload, queued: true } satisfies RecordImportPayload)
    if (!result.ok) throw new HttpError(422, result.error, result.message)
    return ok({ ...payload, done: result.data as RecordImportPayload["done"] } satisfies RecordImportPayload)
  } catch (error) {
    if (!(error instanceof RecordError) && (error as { code?: string }).code !== "invalid_csv") throw error
    throw new HttpError(422, (error as RecordError).code, (error as Error).message)
  }
}
