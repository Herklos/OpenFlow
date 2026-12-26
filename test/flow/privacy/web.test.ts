// Privacy on the page: what is past its time, what forgetting would touch, and the forget gesture that names that plan.
import assert from "node:assert/strict"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { call, serve } from "../web/helpers.ts"
import { EMAIL, hiring, NAME } from "./fixture.ts"

test("due records with why, the plan of a forget, and a gesture refused when the plan changed", async (t) => {
  const p = hiring(t)
  p.ok("record", "set", "CAN-1", "--status", "rejected")
  const log = join(p.root, ".flows/records/candidate/CAN-1.log.jsonl")
  writeFileSync(log, readFileSync(log, "utf8").replaceAll(/"at":"\d{4}/g, '"at":"2000'))
  const host = await startHost({ root: p.root, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.root)
  const get = async (path: string) => (await call(web, `/api/flow/${path}`)).json
  const forget = (gesture: object) => call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "forget", id: "CAN-1", ...gesture } } })

  const { due } = await get("privacy")
  assert.equal(due[0].id, "CAN-1")
  assert.match(due[0].why, /[Cc]andidate: kept 30 days after it got the status rejected \(2000-/)
  const about = await get(`privacy/about?q=${encodeURIComponent(EMAIL)}`)
  assert.equal(about.records[0].id, "CAN-1")
  assert.equal((await call(web, "/api/flow/privacy/about?q=a")).status, 400)

  const shown = await get("records/CAN-1/forget")
  assert.match(shown.plan, /^[0-9a-f]{64}$/)
  assert.ok(shown.unreachable.length && shown.values.some((v: { text: string }) => v.text === NAME))
  assert.equal((await call(web, "/api/flow/records/CAN-9/forget")).status, 404)
  assert.equal((await forget({})).status, 400, "the page names the plan it showed")

  p.write("letters/offer.md", `Dear ${NAME},`)
  const late = await forget({ plan: shown.plan })
  assert.deepEqual([late.status, late.json.error], [409, "plan_changed"], late.body)
  assert.ok(existsSync(join(p.root, ".flows/records/candidate/CAN-1.md")))

  const now = await get("records/CAN-1/forget")
  assert.ok(now.kept.some((f: { path: string }) => f.path === "letters/offer.md"))
  const done = await forget({ plan: now.plan })
  assert.equal(done.status, 200, done.body)
  assert.ok(!existsSync(join(p.root, ".flows/records/candidate/CAN-1.md")))
})

test("the page cancels the runs that hold the person and forgets, with the host at work", async (t) => {
  const p = hiring(t)
  const host = await startHost({ root: p.root, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.root)
  const send = (gesture: object) => call(web, "/api/flow/gesture", { method: "POST", body: { gesture } })
  const { run } = (await send({ type: "start", flow: "screen", inputs: { candidate: "CAN-1" } })).json
  await host.engine.idle(run)

  const shown = (await call(web, "/api/flow/records/CAN-1/forget")).json
  assert.deepEqual(shown.cancels, [run])
  assert.equal((await send({ type: "forget", id: "CAN-1", plan: shown.plan })).json.error, "run_going")
  const done = await send({ type: "forget", id: "CAN-1", plan: shown.plan, cancel: true })
  assert.equal(done.status, 200, done.body)
  assert.equal((await call(web, `/api/flow/runs/${run}`)).json.run.status, "cancelled")
  assert.ok(!existsSync(join(p.root, ".flows/records/candidate/CAN-1.md")))
})
