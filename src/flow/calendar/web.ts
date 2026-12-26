// GET /calendar/<domain>.ics?key=
import type { IncomingMessage, ServerResponse } from "node:http"
import { HttpError, SECURITY } from "../web/http.ts"
import { domainCalendar } from "./feed.ts"
import { keyFits } from "./key.ts"

export function sendCalendar(req: IncomingMessage, res: ServerResponse, root: string, parts: string[], key: string): void {
  const nothing = () => new HttpError(404, "not_found", "Nothing is here.")
  if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method_not_allowed", "Not allowed here.")
  const name = parts.length === 3 && parts[2]!.endsWith(".ics") ? parts[2]!.slice(0, -".ics".length) : ""
  // Off, a wrong key and an unknown name answer alike: the address says nothing to who has no key.
  if (!keyFits(root, key) || !name) throw nothing()
  const text = domainCalendar(root, name)
  if (text === undefined) throw nothing()
  res.writeHead(200, { ...SECURITY, "content-type": "text/calendar; charset=utf-8", "content-length": Buffer.byteLength(text) }).end(req.method === "HEAD" ? undefined : text)
}
