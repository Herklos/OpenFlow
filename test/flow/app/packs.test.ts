import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import assert from "node:assert/strict"
import { bringsText, filesText, findPacks, groupPacks, inTheWay, missing, orderPacks } from "../../../apps/openflow/src/packs/model.ts"
import type { PackPlanPayload, PackRow } from "../../../src/flow/web/contract.ts"

const pack = (name: string, over: Partial<PackRow> = {}): PackRow =>
  ({ name, title: name, description: "", field: name, version: "1.0.0", flows: [], domains: [], kinds: [], roles: [], needs: [], builtin: true, installed: null, changed: 0, ...over })

test("a pack says what it brings", () => {
  const one = { name: "a", title: "A" }
  assert.equal(bringsText(pack("x", { flows: [one, one], kinds: [one], domains: [one] })), "2 flows, 1 kind of records and 1 domain")
  assert.equal(bringsText(pack("x", { flows: [one] })), "1 flow")
})

test("added packs come first, and a search looks at flows and records too", () => {
  const packs = [pack("sales"), pack("legal", { kinds: [{ name: "contract", title: "Contract" }] }), pack("people", { installed: "1.0.0" })]
  assert.deepEqual(orderPacks(packs).map((p) => p.name), ["people", "legal", "sales"])
  assert.deepEqual(findPacks(packs, " Contr ").map((p) => p.name), ["legal"])
  assert.equal(findPacks(packs, "").length, 3)
})

test("a plan counts its files and names the ones in the way", () => {
  const plan = { name: "x", version: "1.0.0", installed: null, also: [], deletes: [], conflicts: [], triggers: [], actions: [], files: [{ path: "a", state: "new" }, { path: "b", state: "same" }, { path: "c", state: "changed" }] } satisfies PackPlanPayload
  assert.equal(filesText(plan), "1 new file, 1 already there")
  assert.deepEqual(inTheWay(plan), ["c"])
  assert.deepEqual(missing(pack("x", { needs: [{ kind: "secret", name: "KEY", ok: false, note: "" }] })).length, 1)
})

test("the field of every pack that comes with it belongs to a group", () => {
  const dir = new URL("../../../templates/packs/", import.meta.url)
  const packs = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => pack(d.name, { field: /^field: *"?([^"\n]*)/m.exec(readFileSync(new URL(`${d.name}/pack.yaml`, dir), "utf8"))?.[1] ?? "" }))
  assert.ok(packs.length > 20)
  assert.deepEqual(groupPacks(packs, () => false).find(([title]) => title === "Other")?.[1].map((p) => `${p.name}: ${p.field}`) ?? [], [])
})
