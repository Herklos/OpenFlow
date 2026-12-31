// `openflow web`: the page and its API on the loopback interface. Independent of the engine.
import { randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { resolve } from "node:path"
import { calendarAddress } from "../calendar/api.ts"
import { sendCalendar } from "../calendar/web.ts"
import { handleHook } from "../host/triggers/webhook.ts"
import { leaveLost } from "../down/broken.ts"
import { leaveRefused } from "../host/triggers/refused.ts"
import { loadExpoBundle } from "../../web/expo/assets.ts"
import { serveExpo } from "../../web/expo/serve.ts"
import { isLocalRequest } from "../../web/remote/host.ts"
import { testConnection } from "./connections.ts"
import { sendFile } from "./files.ts"
import { sendShown } from "../attach/web.ts"
import { installPack } from "./packs.ts"
import { importRecords } from "../records/transfer/web.ts"
import { errorReply, HttpError, ok, readJson, refuseHost, SECURITY, sendJson, sendJsonAndDrain, type Reply } from "./http.ts"
import { saveKind, validateKind } from "./kinds.ts"
import { resumeProvider, saveLimit } from "./limits.ts"
import { saveRules } from "../rules/save.ts"
import { saveConfig } from "./config.ts"
import { handleRead, type ReadContext } from "./reads.ts"
import { createRunIndex } from "./runs.ts"
import { createStream } from "./stream.ts"
import { MANAGER_GESTURES, signedIn, type SignedIn } from "../people/web.ts"
import { createGestures, saveDomain, saveFlow, validate, validateDomain } from "./writes.ts"

export type FlowWebOptions = {
  root: string
  port?: number
  host?: string
  token?: string
  write?: boolean
  version?: string
  /** The person who started the page, whose address it prints. */
  person?: string
  log?: (line: string) => void
  pingMs?: number
}
export type FlowWebHandle = { url: string; port: number; token: string; close: () => Promise<void> }

const URL_MAX = 2048
const SOURCE_BODY_MAX = 2 * 1024 * 1024 + 4096
const GESTURE_BODY_MAX = 256 * 1024
const TOKEN = /^[A-Za-z0-9_-]{22,128}$/
const TOKEN_PARAMS = ["t", "token", "access_token"]
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"])

export async function startFlowWeb(options: FlowWebOptions): Promise<FlowWebHandle> {
  const root = resolve(options.root)
  const host = options.host ?? "127.0.0.1"
  if (!LOOPBACK.has(host)) throw new Error(`openflow web serves this machine only: use 127.0.0.1, localhost or ::1, not ${host}. To reach it from elsewhere, use an SSH tunnel.`)
  const token = options.token ?? randomBytes(16).toString("base64url")
  if (!TOKEN.test(token)) throw new Error("The token must be 22 to 128 characters of A-Z, a-z, 0-9, - and _.")
  const who = signedIn(root, token, options.person)
  const write = options.write ?? false
  const runs = createRunIndex(root)
  const context: ReadContext = { root, write, version: options.version ?? "0.0.0", runs }
  const stream = createStream({ root, runs, pingMs: options.pingMs })
  const gesture = createGestures(root)
  const bundle = () => loadExpoBundle(undefined, "flow-app.json")
  let port = 0

  const requireWrite = (req: IncomingMessage) => {
    const site = req.headers["sec-fetch-site"]
    if (req.headers.origin !== `http://${req.headers.host}` || (site !== undefined && site !== "same-origin")) {
      throw new HttpError(403, "bad_origin", "Changes are accepted only from this server's own page.")
    }
  }
  const open = (req: IncomingMessage) => {
    requireWrite(req)
    if (!write) throw new HttpError(403, "read_only", "This server is read-only.", { next: "Start it in write mode to make changes." })
  }

  const api = async (req: IncomingMessage, parts: string[], query: URLSearchParams, me: SignedIn): Promise<Reply> => {
    const method = req.method ?? "GET"
    // Who could change a flow or the people could also answer in every name.
    const writable = (request: IncomingMessage) => {
      open(request)
      if (!me.manage) throw new HttpError(403, "not_a_manager", "Only a manager may change this.", { next: "Whoever runs OpenFlow sets `manage: true` for a person in .flows/config.yaml." })
    }
    if (parts.length === 3 && parts[0] === "domains" && parts[2] === "calendar" && ["GET", "HEAD", "POST"].includes(method)) {
      if (method === "POST") {
        writable(req)
        await readJson(req, GESTURE_BODY_MAX)
      }
      return calendarAddress(root, parts[1]!, method === "POST")
    } else if (method === "GET" || method === "HEAD") {
      const found = await handleRead({ ...context, me }, parts, query)
      if (found) return found
    } else if (method === "PUT" && parts.length === 2 && parts[0] === "flows") {
      writable(req)
      return saveFlow(root, parts[1]!, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "PUT" && parts.length === 2 && parts[0] === "domains") {
      writable(req)
      return saveDomain(context, parts[1]!, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "POST" && parts.length === 3 && parts[0] === "domains" && parts[2] === "validate") {
      requireWrite(req)
      return validateDomain(context, parts[1]!, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "PUT" && parts.length === 2 && parts[0] === "kinds") {
      writable(req)
      return saveKind(root, parts[1]!, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "POST" && parts.length === 3 && parts[0] === "kinds" && parts[2] === "validate") {
      requireWrite(req)
      return validateKind(root, parts[1]!, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "PUT" && parts.length === 1 && parts[0] === "limits") {
      writable(req)
      return saveLimit(root, await readJson(req, GESTURE_BODY_MAX))
    } else if (method === "POST" && parts.length === 1 && parts[0] === "rules") {
      writable(req)
      return saveRules(root, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "POST" && parts.length === 1 && parts[0] === "config") {
      writable(req)
      return saveConfig(root, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "POST" && parts.length === 3 && parts[0] === "connections" && parts[2] === "test") {
      writable(req)
      return testConnection(root, parts[1]!)
    } else if (method === "POST" && parts.length === 3 && parts[0] === "providers" && parts[2] === "resume") {
      writable(req)
      return resumeProvider(root, parts[1]!)
    } else if (method === "POST" && parts.length === 2 && parts[0] === "refused" && parts[1] === "leave") {
      writable(req)
      const { flow, at, file } = await readJson(req, GESTURE_BODY_MAX)
      if (typeof file === "string") {
        if (!leaveLost(root, file)) throw new HttpError(404, "not_found", "This file is no longer listed.")
        return ok({ left: file })
      }
      if (typeof flow !== "string" || typeof at !== "string" || !leaveRefused(root, flow, at)) throw new HttpError(404, "not_found", "This start is no longer listed.")
      return ok({ left: flow })
    } else if (method === "POST" && parts.length === 2 && parts[0] === "records" && parts[1] === "import") {
      requireWrite(req)
      const body = await readJson(req, SOURCE_BODY_MAX)
      if (body.confirm !== undefined) open(req)
      return importRecords(root, body, me.person)
    } else if (method === "POST" && parts.length === 1 && parts[0] === "validate") {
      requireWrite(req)
      return validate(root, await readJson(req, SOURCE_BODY_MAX))
    } else if (method === "POST" && parts.length === 2 && parts[0] === "packs") {
      writable(req)
      await readJson(req, GESTURE_BODY_MAX)
      return installPack(root, parts[1]!)
    } else if (method === "POST" && parts.length === 1 && parts[0] === "gesture") {
      open(req)
      const body = await readJson(req, GESTURE_BODY_MAX)
      if (MANAGER_GESTURES.has(String((body.gesture as { type?: unknown } | undefined)?.type))) writable(req)
      return gesture(body, me.person)
    } else throw new HttpError(405, "method_not_allowed", "Not allowed here.")
    throw new HttpError(404, "not_found", "Nothing is here.")
  }

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const raw = req.url ?? "/"
    if (raw.length > URL_MAX) throw new HttpError(414, "uri_too_long", "The address is too long.")
    if (!isLocalRequest(req.headers, port, host, req.socket.remoteAddress)) return refuseHost(req, res, raw, port)
    let url: URL
    let parts: string[]
    try {
      url = new URL(raw, "http://local")
      parts = url.pathname.split("/").map(decodeURIComponent)
    } catch { throw new HttpError(400, "bad_url", "The address cannot be read.") }
    // Callers of a hook hold its secret, not the page's token, and their query is their own.
    if (parts[1] === "hook") {
      if (parts.length !== 3) throw new HttpError(404, "not_found", "Nothing is here.")
      return void sendJson(res, await handleHook(root, req, parts[2]!, url.searchParams, { write, log: options.log }))
    }
    // A calendar program has no token either: this address has a key of its own.
    if (parts[1] === "calendar") return sendCalendar(req, res, root, parts, url.searchParams.get("key") ?? "")
    if (TOKEN_PARAMS.some((name) => url.searchParams.has(name))) throw new HttpError(401, "token_in_query", "A token is never accepted in the address.")
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
      if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method_not_allowed", "Not allowed here.")
      // The bundle has no icon; an empty answer keeps the console clean.
      if (url.pathname === "/favicon.ico") res.writeHead(204, SECURITY).end()
      else serveExpo(req, res, url.pathname, bundle)
      return
    }
    const me = who(req.headers.authorization ?? "")
    if (!me) throw new HttpError(401, "unauthorized", "This request has no valid token.")
    if (parts[2] !== "flow") throw new HttpError(404, "not_found", "Nothing is here.")
    const rest = parts.slice(3)
    if (req.method === "GET" && rest.length === 1 && rest[0] === "stream") return stream.add(req, res)
    if ((req.method === "GET" || req.method === "HEAD") && rest.length > 4 && rest[0] === "runs" && rest[2] === "files") {
      return sendFile(res, root, rest[1]!, rest[3]!, rest.slice(4).join("/"), url.searchParams)
    }
    if ((req.method === "GET" || req.method === "HEAD") && rest.length === 5 && rest[0] === "runs" && rest[2] === "shown") {
      return sendShown(res, root, rest[1]!, rest[3]!, rest[4]!, url.searchParams)
    }
    sendJson(res, await api(req, rest, url.searchParams, me))
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!(error instanceof HttpError)) options.log?.(`openflow web: ${req.method} ${req.url?.split("?")[0]}: ${(error as Error).stack ?? error}`)
      if (res.headersSent) return res.destroy()
      const known = error instanceof HttpError ? error : new HttpError(500, "internal", "The server failed to answer.")
      if (req.complete) return sendJson(res, errorReply(known))
      // An unread body would be parsed as the next request, so the connection ends with this reply.
      res.setHeader("Connection", "close")
      sendJsonAndDrain(req, res, errorReply(known))
    })
  })
  server.requestTimeout = 30_000
  await new Promise<void>((done, fail) => {
    server.once("error", fail)
    server.listen(options.port ?? 0, host, () => { server.off("error", fail); done() })
  })
  port = (server.address() as { port: number }).port
  const url = `http://${host === "::1" ? "[::1]" : host}:${port}/#t=${token}`
  const close = async () => {
    stream.close()
    await new Promise<void>((done) => {
      server.close(() => done())
      server.closeAllConnections()
    })
  }
  return { url, port, token, close }
}
