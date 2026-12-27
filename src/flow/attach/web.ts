// GET /api/flow/runs/:run/shown/:node/:n: one file of `show`, by its number, never by a path of the request.
import type { ServerResponse } from "node:http"
import { basename } from "node:path"
import { changedFrom, look, markChanged, SHOWN_MAX_BYTES, shownPath, shownType } from "./shown.ts"
import { hydrate } from "../run/journal.ts"
import { readEvents, readNeeds, readRun } from "../run/read.ts"
import type { HumanRequest, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { encoded } from "../web/files.ts"
import { HttpError, SECURITY } from "../web/http.ts"
import { RUN_ID } from "../web/reads.ts"

const INLINE: Record<string, string> = {
  "image/png": "image/png", "image/jpeg": "image/jpeg", "image/gif": "image/gif", "image/webp": "image/webp",
  "application/pdf": "application/pdf", "text/plain": "text/plain; charset=utf-8",
}

/** Each need's `request.shown[n].changed`, looked up now. */
export function withChanged(root: string, needs: NeedItem[]): NeedItem[] {
  return needs.map((need) => {
    if (!need.request.shown) return need
    const run = readRun(root, need.run)
    return run ? { ...need, request: { ...need.request, shown: markChanged(root, need.run, run.nodes, need.request.shown) } } : need
  })
}

/** The question that waits, or the last one the node asked. */
export function lastQuestion(root: string, run: RunState, node: string, index?: number): HumanRequest | undefined {
  const waiting = readNeeds(root).find((n) => n.run === run.id && n.node === node && n.index === index && n.request.kind === "human")
  if (waiting) return waiting.request
  const event = readEvents(root, run.id).findLast((e) => {
    const data = e.data as { node?: string; index?: number }
    return e.type === "node_waiting" && data.node === node && data.index === index
  })
  const request = event && (hydrate(root, run.id, event).data as { request?: HumanRequest }).request
  return request?.kind === "human" ? request : undefined
}

export function sendShown(res: ServerResponse, root: string, id: string, node: string, n: string, query: URLSearchParams): void {
  const run = RUN_ID.test(id) ? readRun(root, id) : undefined
  if (!run) throw new HttpError(404, "unknown_run", `There is no run ${id}.`)
  const index = query.get("index")
  if (index !== null && !/^\d{1,9}$/.test(index)) throw new HttpError(400, "invalid_query", "index is a whole number.")
  if (!/^\d{1,3}$/.test(n)) throw new HttpError(400, "invalid_query", "A file is named by its number in `shown`.")
  const request = lastQuestion(root, run, node, index === null ? undefined : Number(index))
  const file = request?.shown?.[Number(n)]
  if (!file) throw new HttpError(404, "unknown_file", request ? "The question shows no such file." : "There is no such question; for one item of a list, say ?index=.")
  const real = shownPath(root, id, run.nodes, file)
  const seen = real === undefined ? undefined : look(real)
  if (!seen) throw new HttpError(404, "unknown_file", `${file.name} is not there to be read.`)
  if (!seen.data) throw new HttpError(413, "too_large", `${file.name} is over ${SHOWN_MAX_BYTES / 1024 / 1024} MB: open it on this machine.`)
  const changed = changedFrom(file, seen)
  // Changed bytes get the type they have now: the old one does not speak for them.
  const inline = INLINE[changed ? shownType(file.name.includes(".") ? file.name : file.path, seen.data) : file.type ?? ""]
  const name = basename(file.name)
  res.writeHead(200, {
    ...SECURITY,
    "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
    "Content-Type": inline ?? "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encoded(name)}`,
    "Content-Length": String(seen.data.length),
    ...(changed ? { "X-Changed": "1" } : {}),
  })
  res.end(res.req.method === "HEAD" ? undefined : seen.data)
}
