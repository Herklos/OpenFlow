// The accounting pack with a running host: a claim from its receipt to the approval by two people.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { makePersonKey } from "../../../src/flow/people/keys.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { readNeeds } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { settle, until } from "../host/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

test("a receipt becomes a claim that two people approve, neither of them the claimant", async (t) => {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: {}\n  ben: {}\n  cam: {}\n")
  const claim = () => listRecords(p.dir, "expense-claim", loadKinds(p.dir)).records[0]!
  const asked = (node: string) => readNeeds(p.dir).find((n) => n.flow === "expense-claim" && n.node === node)
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const [ana, ben, cam] = ["ana", "ben", "cam"].map((id) => ({ port: web.port, token: makePersonKey(p.dir, id) })) as [typeof web, typeof web, typeof web]
  const decide = (who: typeof web, node: string, choice: string, click: string, fields: Record<string, Json> = {}) =>
    call(who, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run: asked(node)!.run, node, choice, fields }, click_id: click } })

  await settle()
  p.write("inbox/expenses/train.txt", "Rail ticket, 2 March, 42.00 EUR")
  await until(() => asked("complete"), 20_000)
  assert.equal(claim().status, "draft")
  const values = { claimant: "ana", date: "2026-03-02", amount: 42, vat: 3.82, currency: "EUR", category: "travel", reason: "Visit a customer" }
  assert.equal((await decide(ana, "complete", "submit", "c", values)).status, 200)
  await until(() => asked("approve"))
  assert.deepEqual([claim().status, claim().fields.amount, claim().fields.receipt], ["submitted", 42, "inbox/expenses/train.txt"])

  const own = await decide(ana, "approve", "approve", "a")
  assert.deepEqual([own.status, own.json.error], [403, "not_yours"])
  assert.equal((await decide(ben, "approve", "approve", "b")).status, 200)
  await until(() => asked("approve")?.request.approvals?.length === 1)
  await settle()
  assert.equal(claim().status, "submitted", "one alone approves nothing")
  assert.equal((await decide(cam, "approve", "approve", "d")).status, 200)
  await until(() => claim().status === "approved")
})
