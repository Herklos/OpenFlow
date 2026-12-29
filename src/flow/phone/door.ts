// The small page a paired phone reaches: it lists the questions that wait and takes answers. It shares nothing with the desk page: other port, other keys, no other route.
import { randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { sendShown } from "../attach/web.ts"
import { gestureResult, hostStatus, sendGesture } from "../host/index.ts"
import type { Json } from "../types.ts"
import { errorReply, HttpError, ok, readJson, SECURITY, sendJson, sendJsonAndDrain, type Reply } from "../web/http.ts"
import { isLoopbackAddr } from "../../web/remote/host.ts"
import { closeAddress, NetworkError, openAddress, tailscaleQuick, whose, type Exec } from "./network.ts"
import { PAGE } from "./page/index.ts"
import { checkPasskey, newPasskey, PasskeyError, type Expected } from "./passkey.ts"
import { pushAddress, pushKey } from "./push.ts"
import type { Given } from "./ahead.ts"
import { questions, refusal, setsOff, type PhoneQuestion } from "./questions.ts"
import { addPhone, changePhones, phoneOf, readPhones, removePhone, takeCode, usePort, type Phone, type PhoneState } from "./store.ts"

export const COOKIE = "__Host-openflow-phone"
const ASK_MS = 120_000
const RESULT_MS = 10_000
const BODY_MAX = 64 * 1024
/** How often the address is looked at, and tried again after a failure. */
const LOOK_MS = 15_000
const COOKIE_AGE_S = 400 * 24 * 3600
const NAME = /^[^\p{C}]{1,40}$/u

export type DoorOptions = { root: string; log?: (line: string) => void; now?: () => number; exec?: Exec }
export type Door = { tick(): Promise<void>; close(): Promise<void> }

type Asked = { phone: string; challenge: string; expires: number; question: PhoneQuestion; given: Given }

const cookieOf = (req: IncomingMessage) =>
  (req.headers.cookie ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? ""

/** At most `most` in a minute. */
function limiter(most: number, now: () => number) {
  let times: number[] = []
  return () => {
    times = times.filter((t) => now() - t < 60_000)
    if (times.length >= most) throw new HttpError(429, "too_many", "Too many tries. Wait a minute.")
    times.push(now())
  }
}

const text = (body: Record<string, unknown>, key: string, max: number): string => {
  const value = body[key]
  if (typeof value !== "string" || value.length > max) throw new HttpError(400, "invalid_body", `\`${key}\` is missing or not valid.`)
  return value
}

const object = (value: unknown, key: string): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "invalid_body", `\`${key}\` is missing or not valid.`)
  return value as Record<string, unknown>
}

export function createDoor({ root, log = () => {}, now = Date.now, exec = tailscaleQuick }: DoorOptions): Door {
  const pairs = new Map<string, { challenge: string; expires: number }>()
  const asks = new Map<string, Asked>()
  const pairing = limiter(10, now)
  const answering = limiter(30, now)
  const random = () => randomBytes(32).toString("base64url")

  const keep = <T extends { expires: number }>(map: Map<string, T>, value: T): string => {
    for (const [id, one] of map) if (one.expires <= now()) map.delete(id)
    while (map.size >= 50) map.delete(map.keys().next().value!)
    const id = random()
    map.set(id, value)
    return id
  }
  /** Each is used once, whatever comes of it. */
  const take = <T extends { expires: number }>(map: Map<string, T>, id: unknown): T | undefined => {
    const found = typeof id === "string" ? map.get(id) : undefined
    map.delete(id as string)
    return found && found.expires > now() ? found : undefined
  }
  const expected = (state: PhoneState, challenge: string): Expected => ({ challenge, origin: `https://${state.host}`, rpId: state.host!.replace(/:\d+$/, "") })
  const signed = <T>(work: () => T): T => {
    try { return work() } catch (e) {
      throw e instanceof PasskeyError ? new HttpError(403, "not_confirmed", `Not accepted: ${e.message}.`) : e
    }
  }

  const waiting = (id: unknown) => {
    const question = questions(root).find((q) => q.id === id)
    if (!question) throw new HttpError(409, "changed", "This question was answered or has changed. Read it again.")
    if (question.desk) throw new HttpError(403, "desk_only", `This one stays at the desk: ${question.desk}.`)
    return question
  }
  const running = () => {
    if (!hostStatus(root).running) throw new HttpError(409, "no_host", "OpenFlow is not running flows on your computer, so nothing was sent.")
  }

  async function pair(state: PhoneState, step: string, body: Record<string, unknown>): Promise<Reply & { token?: string }> {
    if (step === "begin") {
      pairing()
      if (!takeCode(root, body.code, now())) throw new HttpError(403, "bad_code", "This code is wrong, used or too old. Ask for a new one at the desk.")
      const challenge = random()
      const ticket = keep(pairs, { challenge, expires: now() + ASK_MS })
      return ok({ ticket, challenge, rp: expected(state, "").rpId, user: randomBytes(16).toString("base64url") })
    }
    const open = take(pairs, body.ticket)
    if (!open) throw new HttpError(403, "too_late", "This took too long. Ask for a new code at the desk.")
    const name = text(body, "name", 40).trim()
    if (!NAME.test(name)) throw new HttpError(400, "invalid_body", "Give the phone a name.")
    const passkey = signed(() => newPasskey(object(body.credential, "credential"), expected(state, open.challenge)))
    const { token, phone } = addPhone(root, name, passkey, now())
    return { ...ok({ status: "pending", name, number: phone.number }), token }
  }

  function begin(phone: Phone, body: Record<string, unknown>): Reply {
    answering()
    running()
    const question = waiting(body.question)
    const fields = body.fields === undefined ? {} : object(body.fields, "fields") as Record<string, Json>
    const given: Given = { choice: text(body, "choice", 500), note: body.note === undefined ? "" : text(body, "note", 20_000), fields }
    const why = refusal(root, question, given)
    if (why) throw new HttpError(422, "refused", `${why[0]!.toUpperCase()}${why.slice(1)}.`)
    const challenge = random()
    const ahead = setsOff(root, question, given)
    return ok({ ask: keep(asks, { phone: phone.id, challenge, expires: now() + ASK_MS, question, given }), challenge, passkey: phone.passkey.id, ...ahead })
  }

  async function finish(state: PhoneState, phone: Phone, body: Record<string, unknown>): Promise<Reply> {
    const ask = take(asks, body.ask)
    if (!ask || ask.phone !== phone.id) throw new HttpError(403, "too_late", "This took too long, so nothing was sent. Answer again.")
    const count = signed(() => checkPasskey(phone.passkey, object(body.credential, "credential"), expected(state, ask.challenge)))
    changePhones(root, (fresh) => {
      const mine = fresh.phones.find((p) => p.id === phone.id)
      if (!mine) throw new HttpError(401, "not_paired", "This phone was removed.")
      mine.passkey.count = count
    })
    running()
    const { run, node, index, since } = waiting(ask.question.id)
    const sent = sendGesture(root, { type: "decide", run, node, ...(index === undefined ? {} : { index }), since, by: "you", ...ask.given, phone: { id: phone.id, name: phone.name } })
    const result = await gestureResult(root, sent.id, RESULT_MS)
    if (!result) throw new HttpError(504, "unknown", "Your computer did not say whether the answer counted. Look at the list again.")
    if (!result.ok) throw new HttpError(409, result.error, result.message)
    log(`phone: ${phone.name} answered ${node} of ${run}: ${ask.given.choice}`)
    return ok({ ok: true })
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const state = readPhones(root)
    const post = req.method === "POST"
    // The private network adds the login to what comes through it, and only what comes through it is served.
    if (!state.on || !state.host || !state.login || !isLoopbackAddr(req.socket.remoteAddress ?? "") || req.headers.host !== state.host || req.headers["tailscale-user-login"] !== state.login) {
      throw new HttpError(403, "bad_host", "Open the address that openflow phone gave, on your private network.")
    }
    if ((req.url ?? "").length > 512) throw new HttpError(414, "uri_too_long", "The address is too long.")
    if (!post && req.method !== "GET") throw new HttpError(405, "method_not_allowed", "Not allowed here.")
    const url = new URL(req.url ?? "/", "http://door")
    const path = url.pathname
    if (!post && Object.hasOwn(PAGE, path)) {
      const { type, body } = PAGE[path]!
      return void res.writeHead(200, { ...SECURITY, "Content-Type": type, "Content-Length": String(Buffer.byteLength(body)) }).end(body)
    }
    if (!path.startsWith("/api/")) throw new HttpError(404, "not_found", "Nothing is here.")
    const site = req.headers["sec-fetch-site"]
    if ((post && req.headers.origin !== `https://${state.host}`) || (site !== undefined && site !== "same-origin" && (post || site !== "none"))) {
      throw new HttpError(403, "bad_origin", "Only this page may ask.")
    }
    if (post && (path === "/api/pair/begin" || path === "/api/pair/finish")) {
      const { token, ...reply } = await pair(state, path.slice(10), await readJson(req, BODY_MAX))
      if (token) res.setHeader("Set-Cookie", `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_AGE_S}`)
      return sendJson(res, reply)
    }
    const phone = phoneOf(root, cookieOf(req), now())
    if (path === "/api/me" && !post && phone) {
      return sendJson(res, ok(phone.status === "active" ? { status: "active", name: phone.name, push: !!phone.push, push_key: pushKey(root) } : { status: "pending", name: phone.name, number: phone.number }))
    }
    if (phone?.status !== "active") throw new HttpError(401, "not_paired", "This phone is not paired.")
    if (!post && path === "/api/questions") return sendJson(res, ok({ running: hostStatus(root).running, questions: questions(root) }))
    if (!post && path === "/api/file") {
      const question = waiting(url.searchParams.get("question"))
      return sendShown(res, root, question.run, question.node, url.searchParams.get("n") ?? "", new URLSearchParams(question.index === undefined ? {} : { index: String(question.index) }))
    }
    if (!post) throw new HttpError(404, "not_found", "Nothing is here.")
    const body = await readJson(req, BODY_MAX)
    if (path === "/api/answer/begin") return sendJson(res, begin(phone, body))
    if (path === "/api/answer/finish") return sendJson(res, await finish(state, phone, body))
    if (path === "/api/push") {
      const endpoint = body.endpoint === null ? undefined : pushAddress(body.endpoint)
      if (body.endpoint !== null && !endpoint) throw new HttpError(422, "invalid_push", "This browser's push service is not known here.")
      changePhones(root, (fresh) => {
        const mine = fresh.phones.find((p) => p.id === phone.id)
        if (mine) { if (endpoint) mine.push = { endpoint }; else delete mine.push }
      })
      return sendJson(res, ok({ push: !!endpoint }))
    }
    if (path === "/api/forget") {
      removePhone(root, phone.id)
      res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`)
      return sendJson(res, ok({ ok: true }))
    }
    throw new HttpError(404, "not_found", "Nothing is here.")
  }

  let server: Server | undefined
  let port: number | undefined
  let host: string | undefined
  let served = false
  let looked = 0
  let said = ""
  const say = (line: string) => { if (line !== said) log(line); said = line }

  const listen = async () => {
    const fresh = createServer({ maxHeaderSize: 16_384 }, (req, res) => {
      handle(req, res).catch((error) => {
        if (!(error instanceof HttpError)) log(`phone: ${req.method} ${req.url?.split("?")[0]}: ${(error as Error).stack ?? error}`)
        if (res.headersSent) return res.destroy()
        const reply = errorReply(error instanceof HttpError ? error : new HttpError(500, "internal", "The server failed to answer."))
        if (req.complete) return sendJson(res, reply)
        res.setHeader("Connection", "close")
        sendJsonAndDrain(req, res, reply)
      })
    })
    fresh.requestTimeout = 30_000
    fresh.maxConnections = 50
    await new Promise<void>((done, fail) => {
      fresh.once("error", fail)
      fresh.listen(0, "127.0.0.1", () => { fresh.off("error", fail); done() })
    })
    server = fresh
    port = (fresh.address() as AddressInfo).port
  }
  /** The address goes first: while it may lead here the port is kept, so that no other program can take it. */
  const shut = async (anyway = false) => {
    const old = server
    if (!old) return
    // A list that cannot be read or written does not keep the address open.
    try { changePhones(root, (state) => { if (state.open === process.pid) delete state.open }) } catch (e) { log(`phone: ${(e as Error).message}`) }
    try { await closeAddress(exec, host!, [port!]) } catch (e) {
      const { message } = e as Error
      if (!anyway) throw new NetworkError(`the address is not closed yet: ${message}`)
      log(`phone: THE ADDRESS IS STILL OPEN AND LEADS TO A PORT THAT NOBODY HOLDS (${message}). Run openflow phone off, or start openflow up again`)
    }
    server = port = undefined
    served = false
    looked = 0
    await new Promise<void>((done) => { old.close(() => done()); old.closeAllConnections() })
  }
  /** The port is ours before the address leads to it. A try that failed keeps the port and goes on next time. */
  const look = async (state: PhoneState) => {
    if (!server) {
      await listen()
      host = state.host!
      usePort(root, port!)
    }
    const whom = await whose(exec, host!, port!)
    if (served && whom === "other") return taken()
    if (whom !== "ours") await openAddress(exec, host!, port!, state.ports)
    served = true
    changePhones(root, (fresh) => { if (fresh.on) fresh.open = process.pid })
    say(`phone: https://${host}`)
  }
  /** Somebody else's page at our address may have been signed at, so nothing a phone holds counts any more. */
  const taken = async () => {
    changePhones(root, (state) => { state.on = false; state.phones = []; delete state.code })
    say("phone: THE ADDRESS OF YOUR PHONES LED ELSEWHERE, OR WAS OPEN TO THE INTERNET. It is off now and every phone is removed. See tailscale serve status, and what ran lately; then clear the page's data on the phone and pair again")
    await shut()
  }

  return {
    /** Opens or shuts the door as the command left it, and looks after the address. */
    async tick() {
      const state = readPhones(root)
      try {
        if (server && (!state.on || state.host !== host)) {
          await shut()
          if (!state.on) say("phone: off")
        }
        if (!state.on || (looked && Date.now() - looked < LOOK_MS)) return
        try { await look(state) } finally { looked = server ? Date.now() : 0 }
      } catch (e) { say(`phone: ${(e as Error).message}`) }
    },
    close: () => shut(true),
  }
}
