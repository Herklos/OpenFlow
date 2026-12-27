// GET /api/flow/runs/:id/files/<node>/<name>: one artifact of a run. Agents wrote these files, so none of them
// may run as a page of this origin.
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import type { ServerResponse } from "node:http"
import { artifactFile, pickArtifact } from "../run/artifacts/read.ts"
import { readRun } from "../run/read.ts"
import { HttpError, SECURITY } from "./http.ts"
import { RUN_ID } from "./reads.ts"

const PLAIN = "text/plain; charset=utf-8"

/** What may be shown in place. Everything else, HTML and SVG above all, is a download of unnamed bytes. */
function shownAs(type: string): string | undefined {
  if (type === "text/plain") return PLAIN
  if (type === "application/pdf" || (type.startsWith("image/") && type !== "image/svg+xml")) return type
}

export const encoded = (name: string) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export function sendFile(res: ServerResponse, root: string, id: string, node: string, rest: string, query: URLSearchParams): void {
  const run = RUN_ID.test(id) ? readRun(root, id) : undefined
  if (!run) throw new HttpError(404, "unknown_run", `There is no run ${id}.`)
  const index = query.get("index")
  if (index !== null && !/^\d{1,9}$/.test(index)) throw new HttpError(400, "invalid_query", "index is a whole number.")
  const found = pickArtifact(run, node, rest, index === null ? undefined : Number(index))
  const file = found && artifactFile(root, found)
  if (!found || !file) throw new HttpError(404, "unknown_file", "The run has no such file.")
  const inline = shownAs(found.type)
  const bytes = readFileSync(file)
  const name = basename(found.name)
  res.writeHead(200, {
    ...SECURITY,
    // Chrome's PDF viewer does not run in a sandbox.
    "Content-Security-Policy": `default-src 'none'; frame-ancestors 'none'${inline === "application/pdf" ? "" : "; sandbox"}`,
    "Content-Type": inline ?? "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encoded(name)}`,
    "Content-Length": String(bytes.length),
  })
  res.end(res.req.method === "HEAD" ? undefined : bytes)
}
