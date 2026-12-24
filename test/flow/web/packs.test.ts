import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import type { PackInstallPayload, PackPlanPayload, PacksPayload } from "../../../src/flow/web/contract.ts"
import { call, project, serve } from "./helpers.ts"

test("the page lists the packs, sees what one writes and adds or updates it", async () => {
  const p = project({})
  const web = await serve(p.root)
  const get = async (path: string) => { const answer = await call(web, path); return { status: answer.status, body: answer.json } }
  const post = async (path: string) => { const answer = await call(web, path, { method: "POST", body: {} }); return { status: answer.status, body: answer.json } }
  const one = async (name: string) => ((await get("/api/flow/packs")).body as PacksPayload).packs.find((pack) => pack.name === name)!

  const finance = await one("finance")
  assert.deepEqual([finance.installed, finance.changed, finance.builtin], [null, 0, true])
  assert.ok([finance.flows, finance.domains, finance.kinds].every((list: { name: string; title: string }[], i) => list.some((one) => one.name === ["invoice-intake", "finance", "invoice"][i] && one.title)))
  assert.ok(finance.title && finance.description && finance.field && finance.needs.every((need) => need.note))

  const plan = (await get("/api/flow/packs/finance/plan")).body as PackPlanPayload
  assert.ok(plan.files.length > 5 && plan.files.every((file) => file.state === "new"))
  assert.ok(plan.triggers.some((line) => line.includes("starts by itself")), plan.triggers.join())

  const mine = join(p.root, ".flows/flows/invoice-intake.yaml")
  mkdirSync(join(p.root, ".flows/flows"), { recursive: true })
  writeFileSync(mine, "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n")
  const refused = await post("/api/flow/packs/finance")
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error, "pack_conflicts")
  assert.deepEqual(refused.body.problems.map((problem: { path: string }) => problem.path), [".flows/flows/invoice-intake.yaml"])
  assert.equal(existsSync(join(p.root, ".flows/packs.lock")), false)
  writeFileSync(mine, readFileSync(join(import.meta.dirname, "../../../templates/packs/finance/flows/invoice-intake.yaml")))

  const added = await post("/api/flow/packs/finance")
  assert.equal(added.status, 200, JSON.stringify(added.body))
  assert.equal((added.body as PackInstallPayload).pack.installed, finance.version)
  writeFileSync(mine, `${readFileSync(mine, "utf8")}# mine\n`)
  assert.equal((await one("finance")).changed, 1)
  const again = (await post("/api/flow/packs/finance")).body as PackInstallPayload
  assert.deepEqual(again.written, [])
  assert.match(readFileSync(mine, "utf8"), /# mine/)

  assert.equal((await post("/api/flow/packs/..%2F..%2Fetc")).status, 404)
  assert.equal((await get("/api/flow/packs/nothing/plan")).status, 404)
})

test("a read-only page sees the packs and cannot add one", async () => {
  const p = project({})
  const web = await serve(p.root, false)
  assert.equal((await call(web, "/api/flow/packs/finance/plan")).status, 200)
  assert.equal((await call(web, "/api/flow/packs/finance", { method: "POST", body: {} })).status, 403)
})
