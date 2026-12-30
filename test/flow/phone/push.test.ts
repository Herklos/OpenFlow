import assert from "node:assert/strict"
import { createPublicKey, verify } from "node:crypto"
import { test } from "node:test"
import { closeAddress, openAddress, whereAmI, type Exec } from "../../../src/flow/phone/network.ts"
import { createTeller, pushAddress, pushKey } from "../../../src/flow/phone/push.ts"
import { readPhones } from "../../../src/flow/phone/store.ts"
import { start } from "../run/helpers.ts"
import { setup } from "./helpers.ts"

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc"

test("only push services of browsers are called", () => {
  assert.equal(pushAddress(ENDPOINT), ENDPOINT)
  for (const bad of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8080/x", "https://a@fcm.googleapis.com/x", "file:///etc/passwd", 4, null]) assert.equal(pushAddress(bad), undefined, String(bad))
})

test("a question is told once, with no content, and an address that is gone is dropped", async () => {
  let time = Date.now()
  const s = await setup(undefined, () => time)
  const { cookie } = await s.pair()
  assert.equal((await s.call("/api/push", { cookie, body: { endpoint: "https://evil.example/x" } })).status, 422)
  assert.deepEqual((await s.call("/api/push", { cookie, body: { endpoint: ENDPOINT } })).json, { push: true })
  const key = pushKey(s.root)
  const sent: { url: string; init: RequestInit }[] = []
  let status = 201
  let quiet = true
  const teller = createTeller({ root: s.root, log: () => {}, now: () => time, quiet: () => quiet, send: (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status }) }) as typeof fetch })
  await teller.tick()
  const { engine } = await s.up()
  await engine.idle(await start(engine, "offers"))
  await teller.tick()
  assert.equal(sent.length, 0, "quiet hours")
  quiet = false
  await teller.tick()
  await teller.tick()
  assert.equal(sent.length, 1)
  const { url, init } = sent[0]!
  assert.equal(url, ENDPOINT)
  assert.equal(init.body, undefined)
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec((init.headers as Record<string, string>).authorization!)!
  assert.equal(k, key)
  const [head, claims, signature] = jwt!.split(".")
  assert.equal(JSON.parse(Buffer.from(claims!, "base64url").toString()).aud, "https://fcm.googleapis.com")
  const point = Buffer.from(key, "base64url")
  const pub = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") } })
  assert.ok(verify("sha256", Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")))
  status = 500
  await engine.idle(await start(engine, "offers"))
  await teller.tick()
  await teller.tick()
  assert.equal(sent.length, 2, "it waits before it tries again")
  time += 61_000
  status = 410
  await teller.tick()
  assert.equal(sent.length, 3)
  assert.equal(readPhones(s.root).phones[0]!.push, undefined)
})

test("the address on the private network is opened for us alone", async () => {
  const host = "mac.example.ts.net:8443"
  const status = { BackendState: "Running", Self: { DNSName: "mac.example.ts.net.", UserID: 7 }, User: { 7: { LoginName: "owner@example.test" } } }
  let config: any = {}
  const calls: string[] = []
  const exec: Exec = (args) => {
    const line = args.join(" ")
    if (line === "status --json") return { ok: true, out: JSON.stringify(status) }
    if (line === "serve status --json") return { ok: true, out: JSON.stringify(config) }
    calls.push(line)
    config = line.endsWith("off") ? {} : { Web: { [host]: { Handlers: { "/": { Proxy: args.at(-1) } } } } }
    return { ok: true, out: "" }
  }
  assert.deepEqual(await whereAmI(exec), { host, login: "owner@example.test" })
  await openAddress(exec, host, 8791)
  assert.deepEqual(calls, ["serve --bg --https=8443 http://127.0.0.1:8791"])
  await closeAddress(exec, host, [9999])
  assert.equal(calls.length, 1, "another program's address is left")
  await assert.rejects(openAddress(exec, host, 9999), /already serves/)
  await closeAddress(exec, host, [8791])
  assert.equal(calls[1], "serve --https=8443 off")
  config = { AllowFunnel: { [host]: true } }
  await assert.rejects(openAddress(exec, host, 8791), /whole internet/)
  await assert.rejects(whereAmI(() => ({ ok: false, out: "", missing: true })), /not installed/)
  await assert.rejects(whereAmI(() => ({ ok: true, out: JSON.stringify({ ...status, BackendState: "Stopped" }) })), /not connected/)
})
