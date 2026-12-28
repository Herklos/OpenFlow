// The page puts a refusal at the field it is about, so the reply names that field.
import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { applyRecord } from "../../../src/flow/records/gesture.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { call, project, serve } from "./helpers.ts"

const FLOW = "version: 1\ninputs:\n  seat: { type: string, kind: seat, when: \"record.status == 'free'\", required: true }\nnodes:\n  a: { type: set, values: { x: 1 } }\n"

test("a record that is not offered and a number that is too high name their field", async () => {
  const p = project({ take: FLOW })
  mkdirSync(join(p.root, ".flows/kinds"), { recursive: true })
  writeFileSync(join(p.root, ".flows/kinds/seat.yaml"), "version: 1\nprefix: SEA\nstatuses: [free, taken]\nfields:\n  rows: { type: number, max: 9 }\n")
  createRecord({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date() }, "seat", { title: "A1", status: "taken" })
  const web = await serve(p.root)
  const refused = await call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "start", flow: "take", inputs: { seat: "SEA-1" } } } })
  assert.deepEqual([refused.status, refused.json.error, refused.json.field], [422, "record_not_offered", "seat"], refused.body)
  const high = applyRecord(p.root, { type: "record", action: "update", kind: "seat", id: "SEA-1", fields: { rows: 12 } } as never, new Date())
  assert.deepEqual([high.ok, !high.ok && high.error, !high.ok && high.field], [false, "out_of_range", "rows"])
})
