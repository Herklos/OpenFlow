// Flows that take a name as an input and keep that person from approving, with a running host and `people:`.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { makePersonKey } from "../../../src/flow/people/keys.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { listRuns, readNeeds } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { settle, until } from "../host/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

async function running(t: TestContext, pack: string) {
  const p = project(t)
  const init = p.cli("init", "--pack", pack, "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: { name: Ana Silva, groups: [team] }\n  ben: { groups: [team] }\n  cam: { groups: [team] }\n")
  const make = (kind: string, title: string, fields: Record<string, Json>) =>
    createRecord({ root: p.dir, kinds: loadKinds(p.dir), by: "owner", now: new Date() }, kind, { title, fields }).id
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const keys = Object.fromEntries(["ana", "ben", "cam"].map((id) => [id, { port: web.port, token: makePersonKey(p.dir, id) }]))
  await settle()
  let click = 0
  const send = (who: string, gesture: Record<string, Json>) => call(keys[who]!, "/api/flow/gesture", { method: "POST", body: { gesture, click_id: `c${click++}` } })
  const asked = (flow: string, node: string, on = "") => readNeeds(p.dir).find((n) => n.flow === flow && n.node === node && n.request.prompt.includes(on))
  const decide = (who: string, flow: string, node: string, choice: string, fields: Record<string, Json> = {}, on = "") =>
    send(who, { type: "decide", run: asked(flow, node, on)!.run, node, choice, fields })
  /** A name that is nobody is refused at the input; the one named, by name, is kept as the id and can not choose it. */
  const own = async (flow: string, input: string, inputs: Record<string, Json>, node: string, choice: string, fields: Record<string, Json> = {}) => {
    const no = await send("ben", { type: "start", flow, inputs: { ...inputs, [input]: "A. Silva" } })
    assert.deepEqual([no.status, no.json.error, no.json.field], [422, "invalid_inputs", input], no.body)
    assert.match(no.json.message, new RegExp(`^inputs\\.${input}: "A\\. Silva" does not name one person`))
    assert.equal(listRuns(p.dir).filter((r) => r.flow === flow).length, 0)
    const yes = await send("ben", { type: "start", flow, inputs: { ...inputs, [input]: "Ana Silva" } })
    assert.equal(yes.status, 200, yes.body)
    await until(() => asked(flow, node), 20_000)
    assert.equal(listRuns(p.dir).find((r) => r.flow === flow)!.id, asked(flow, node)!.run)
    const mine = await decide("ana", flow, node, choice, fields)
    assert.deepEqual([mine.status, mine.json.error], [403, "not_yours"], mine.body)
    const other = await decide("cam", flow, node, choice, fields)
    assert.equal(other.status, 200, other.body)
  }
  return { ...p, make, send, asked, decide, own }
}

test("who a purchase is for does not approve it", async (t) => {
  const p = await running(t, "procurement")
  await p.own("purchase-request", "requester", { item: "A desk" }, "approve", "quote")
})

test("who asks for a change does not approve it", async (t) => {
  const p = await running(t, "operations")
  const asset = p.make("it-asset", "Mail server", { owner: "team" })
  await p.own("change-approval", "requester", { change: "Restart it", asset }, "approve", "approve")
})

test("who worked the hours does not approve them", async (t) => {
  const p = await running(t, "project")
  const id = p.make("project", "New office", { owner: "team" })
  await p.own("project-hours", "person", { project: id, hours: 2 }, "approve", "approve")
})

test("who entered a bank account does not confirm it, typed as an input or on the record", async (t) => {
  const p = await running(t, "finance")
  const [OLD, NEW] = ["DE89370400440532013000", "GB33BUKB20201555555555"]
  const supplier = (name: string, account = OLD) => p.make("supplier", name, { name, account, account_ok: OLD })
  const how = { how: "Jo, on the old number" }
  await p.own("supplier-account", "by", { supplier: supplier("Acme"), account: NEW }, "ask", "confirm", how)

  // The record trigger passes who last wrote the record: the owner is no person of `people`, and must still be checked.
  const typed = supplier("Bolt", NEW)
  await until(() => p.asked("supplier-account", "ask", typed), 20_000)
  assert.equal(listRecords(p.dir, "supplier", loadKinds(p.dir)).records.find((r) => r.id === typed)!.fields.account, NEW)
  assert.equal(listRuns(p.dir).find((r) => r.id === p.asked("supplier-account", "ask", typed)!.run)!.trigger, "record")

  const edited = supplier("Cog")
  await settle()
  const edit = await p.send("ana", { type: "record", action: "update", kind: "supplier", id: edited, fields: { account: NEW } })
  assert.equal(edit.status, 200, edit.body)
  await until(() => p.asked("supplier-account", "ask", edited), 20_000)
  const mine = await p.decide("ana", "supplier-account", "ask", "confirm", how, edited)
  assert.deepEqual([mine.status, mine.json.error], [403, "not_yours"], mine.body)
  assert.equal((await p.decide("ben", "supplier-account", "ask", "confirm", how, edited)).status, 200)
})
