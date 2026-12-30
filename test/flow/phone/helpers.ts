// A phone made of code: its passkey, its cookie, and requests as the private network hands them over.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto"
import http from "node:http"
import { after } from "node:test"
import { startHost, type Host } from "../../../src/flow/host/index.ts"
import { COOKIE, createDoor } from "../../../src/flow/phone/door.ts"
import type { Exec } from "../../../src/flow/phone/network.ts"
import { changePhones, confirmPhone, newCode, readPhones } from "../../../src/flow/phone/store.ts"
import { project } from "../run/helpers.ts"

export { project }
export const HOST = "mac.example.ts.net:8443"
export const LOGIN = "owner@example.test"

export const FLOW = `version: 1
title: Offers
inputs:
  amount: { type: number, default: 20 }
nodes:
  ask:
    type: human
    prompt: "Send the offer of {{ inputs.amount }}?"
    show: [offer.txt]
    fields: { amount: { type: number, default: "{{ inputs.amount }}" }, why: { type: string } }
    options: [ { id: send, label: Send it }, { id: drop, label: Drop it, requires: [why] } ]
  send: { type: http, url: "http://127.0.0.1:9/x", method: POST }
  done: { type: set, values: { choice: "{{ nodes.ask.output.choice }}" } }
edges:
  - { from: ask, to: send, when: "output.fields.amount > 1000" }
  - { from: ask, to: done, when: "output.choice == 'drop'" }
`

const cbor = (value: unknown): Buffer => {
  const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]))
  if (typeof value === "number") return value < 0 ? head(1, -1 - value) : head(0, value)
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)])
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value])
  const map = value as Map<unknown, unknown>
  return Buffer.concat([head(5, map.size), ...[...map].flatMap(([k, v]) => [cbor(k), cbor(v)])])
}

export type Twist = { origin?: string; rp?: string; flags?: number; type?: string; count?: number; key?: KeyObject; id?: string }

export class Authenticator {
  readonly id = randomBytes(16)
  readonly pair = generateKeyPairSync("ec", { namedCurve: "P-256" })
  private client = (type: string, challenge: string, origin = `https://${HOST}`) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  private data = (flags: number, { rp = "mac.example.ts.net", count = 0 }: Twist) => {
    const counter = Buffer.alloc(4)
    counter.writeUInt32BE(count)
    return Buffer.concat([createHash("sha256").update(rp).digest(), Buffer.from([flags]), counter])
  }
  create(challenge: string, twist: Twist = {}) {
    const { x, y } = this.pair.publicKey.export({ format: "jwk" }) as { x: string; y: string }
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x, "base64url")], [-3, Buffer.from(y, "base64url")]]))
    const data = Buffer.concat([this.data(twist.flags ?? 0x45, twist), Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, cose])
    return {
      clientDataJSON: this.client(twist.type ?? "webauthn.create", challenge, twist.origin).toString("base64url"),
      attestationObject: cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", data]])).toString("base64url"),
    }
  }
  get(challenge: string, twist: Twist = {}) {
    const client = this.client(twist.type ?? "webauthn.get", challenge, twist.origin)
    const data = this.data(twist.flags ?? 5, twist)
    const signature = sign("sha256", Buffer.concat([data, createHash("sha256").update(client).digest()]), twist.key ?? this.pair.privateKey)
    return { id: twist.id ?? this.id.toString("base64url"), clientDataJSON: client.toString("base64url"), authenticatorData: data.toString("base64url"), signature: signature.toString("base64url") }
  }
}

export type Got = { status: number; headers: http.IncomingHttpHeaders; body: string; json: any }

/** Tailscale, as far as we use it. */
export function network(login = LOGIN) {
  const net: { config: any; calls: string[]; host: string; exec: Exec; target(): string | undefined } = {
    config: {}, calls: [],
    exec: (args) => {
      const line = args.join(" ")
      if (line === "status --json") return { ok: true, out: JSON.stringify({ BackendState: "Running", Self: { DNSName: "mac.example.ts.net.", UserID: 7 }, User: { 7: { LoginName: login } } }) }
      if (line === "serve status --json") return { ok: true, out: JSON.stringify(net.config) }
      net.calls.push(line)
      net.config = line.endsWith("off") ? {} : { Web: { [net.host]: { Handlers: { "/": { Proxy: args.at(-1) } } } } }
      return { ok: true, out: "" }
    },
    host: HOST,
    target: () => net.config.Web?.[net.host]?.Handlers["/"].Proxy,
  }
  return net
}
export async function setup(flows: Record<string, string> = { offers: FLOW }, now?: () => number) {
  const p = project(flows)
  p.write("offer.txt", "An offer")
  changePhones(p.root, (state) => { Object.assign(state, { on: true, host: HOST, login: LOGIN }) })
  const logs: string[] = []
  const net = network()
  const door = createDoor({ root: p.root, log: (line) => logs.push(line), now, exec: net.exec })
  await door.tick()
  let host: Host | undefined
  after(async () => {
    await door.close()
    await host?.close()
  })
  const call = (path: string, { body, cookie, headers = {}, method }: { body?: unknown; cookie?: string; headers?: Record<string, string | undefined>; method?: string } = {}) => new Promise<Got>((done, fail) => {
    const verb = method ?? (body === undefined ? "GET" : "POST")
    const all = { host: HOST, "tailscale-user-login": LOGIN, ...(cookie ? { cookie: `${COOKIE}=${cookie}` } : {}), ...(verb === "GET" ? {} : { origin: `https://${HOST}`, "content-type": "application/json" }), ...headers }
    const req = http.request({ hostname: "127.0.0.1", port: readPhones(p.root).port, path, method: verb, headers: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, string> }, (res) => {
      const chunks: Buffer[] = []
      res.on("data", (c) => chunks.push(c))
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8")
        let json: any
        try { json = JSON.parse(text) } catch { /* not JSON */ }
        done({ status: res.statusCode!, headers: res.headers, body: text, json })
      })
    })
    req.on("error", fail)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
  /** Up to the question at the desk, or past it. */
  const pair = async (confirm = true) => {
    const key = new Authenticator()
    const begun = await call("/api/pair/begin", { body: { code: newCode(p.root, now?.()) } })
    const made = await call("/api/pair/finish", { body: { ticket: begun.json.ticket, name: "Test phone", credential: key.create(begun.json.challenge) } })
    const cookie = /=([^;]+)/.exec(String(made.headers["set-cookie"]))![1]!
    const { id } = changePhones(p.root, (state) => state.phones.at(-1)!)
    if (confirm) confirmPhone(p.root, id, now?.())
    return { key, cookie, id, number: made.json.number as string }
  }
  const up = async () => (host = await startHost({ root: p.root, schedule: false }))
  return { ...p, get port() { return readPhones(p.root).port! }, net, door, logs, call, pair, up }
}
