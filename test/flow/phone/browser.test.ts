// The phone's page in a real browser, behind an https front that stands for the private network.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import http from "node:http"
import https from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { changePhones, confirmPhone, newCode, readPhones } from "../../../src/flow/phone/store.ts"
import { readEvents, readRun } from "../../../src/flow/run/index.ts"
import { findChrome } from "../../helpers.ts"
import { openChrome } from "../../ui/chrome-page.ts"
import { start } from "../run/helpers.ts"
import { LOGIN, setup } from "./helpers.ts"

const chrome = findChrome()

test("a phone pairs, reads a question and answers it with its passkey", { skip: !chrome && "no Chrome" }, async () => {
  const s = await setup()
  const dir = mkdtempSync(join(tmpdir(), "openflow-tls-"))
  after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "1", "-subj", "/CN=phone.localhost", "-addext", "subjectAltName=DNS:phone.localhost", "-keyout", join(dir, "key"), "-out", join(dir, "cert")], { stdio: "pipe" })
  const front = https.createServer({ key: readFileSync(join(dir, "key")), cert: readFileSync(join(dir, "cert")) }, (req, res) => {
    const to = http.request({ hostname: "127.0.0.1", port: s.port, path: req.url, method: req.method, headers: { ...req.headers, "tailscale-user-login": LOGIN } }, (got) => {
      res.writeHead(got.statusCode!, got.headers)
      got.pipe(res)
    })
    req.pipe(to)
  })
  await new Promise<void>((done) => front.listen(0, "127.0.0.1", done))
  after(() => { front.closeAllConnections(); front.close() })
  const host = `phone.localhost:${(front.address() as { port: number }).port}`
  s.net.host = host
  changePhones(s.root, (state) => { state.host = host })
  await s.door.tick()

  const page = await openChrome(chrome!, "flowphone")
  after(() => page.close())
  const q = JSON.stringify
  const shows = async (text: string) => assert.ok(await page.until(`document.body.innerText.includes(${q(text)})`), `no "${text}" on the page: ${await page.read("document.body.innerText")}`)
  const click = async (label: string) => assert.ok(await page.until(`(() => { const el = [...document.querySelectorAll("button")].find((b) => !b.disabled && b.innerText.includes(${q(label)})); el?.click(); return !!el })()`), `no button "${label}"`)
  const type = (label: string, value: string) => page.read(`[...document.querySelectorAll("label")].find((l) => l.innerText.startsWith(${q(label)})).querySelector("input,textarea").value = ${q(value)}`)
  await page.send("Security.setIgnoreCertificateErrors", { ignore: true })
  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true })
  await page.send("WebAuthn.enable")
  await page.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  await page.send("Page.navigate", { url: `https://${host}/#pair=${newCode(s.root)}` })
  await shows("Pair this phone")
  assert.equal(await page.read("location.hash"), "", "the code leaves the address")
  await click("Pair with my fingerprint")
  await shows("Confirm at the desk")
  const [phone] = readPhones(s.root).phones
  await shows(phone!.number!)
  confirmPhone(s.root, phone!.id)
  await shows("Nothing waits for you")

  const engine = (await s.up()).engine
  const run = await start(engine, "offers")
  await engine.idle(run)
  await shows("Waiting for you")
  await click("ask")
  await shows("Send the offer of 20?")
  await shot("question")
  await click("Drop it")
  await shows('needs the field "why"')
  await type("why", "too much")
  await click("Drop it")
  await shows("What this sets off")
  await shot("confirm")
  await click("Confirm with my fingerprint")
  await shows("Answered")
  await engine.idle(run)
  assert.equal(readRun(s.root, run)!.status, "succeeded")
  const { data } = readEvents(s.root, run).find((e) => e.type === "node_decided")! as { data: any }
  assert.deepEqual([data.choice, data.fields.why, data.fields.amount, data.phone.id], ["drop", "too much", 20, phone!.id])
  assert.equal(await page.read("document.cookie"), "", "the page's own script cannot read its key")

  async function shot(name: string) {
    if (!process.env.PHONE_SHOTS) return
    const { writeFileSync } = await import("node:fs")
    const got = await page.send("Page.captureScreenshot", {}) as any
    writeFileSync(join(process.env.PHONE_SHOTS, `${name}.png`), Buffer.from((got.data ?? got.result.data), "base64"))
  }
})
