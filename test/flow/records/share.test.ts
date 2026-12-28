import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { overShared } from "../../../src/flow/records/limits/share.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { applyKind, kindSource } from "../../../src/flow/records/change-kind.ts"
import { mergeRecords } from "../../../src/flow/records/merge/apply.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { applyImport } from "../../../src/flow/records/transfer/apply.ts"
import { planImport } from "../../../src/flow/records/transfer/plan.ts"
import { addToRecord, createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { createHash } from "node:crypto"
import { finished, project, start } from "../run/helpers.ts"

const SITTING = `version: 1
prefix: SIT
statuses: [open]
fields:
  places: { type: number, min: 0 }
`
const BOOKING = `version: 1
prefix: BKG
statuses: [booked, waiting, cancelled]
fields:
  sitting: { type: link, kind: sitting }
  party: { type: number, share_of: { link: sitting, field: places, except: [waiting, cancelled] } }
  note: { type: string }
`

function place(places: number | null = 10, flows: Record<string, string> = {}) {
  const p = project(flows)
  p.write(".flows/kinds/sitting.yaml", SITTING)
  p.write(".flows/kinds/booking.yaml", BOOKING)
  const writer = () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date("2026-03-01T10:00:00.000Z") })
  createRecord(writer(), "sitting", { title: "Fri", fields: places === null ? {} : { places } })
  const book = (party: number, more: Record<string, string> = {}) =>
    createRecord(writer(), "booking", { title: "x", status: more.status ?? "booked", fields: { sitting: more.sitting ?? "SIT-1", party } })
  const set = (id: string, fields: Record<string, string | number | null>) => updateRecord(writer(), id.startsWith("SIT") ? "sitting" : "booking", id, { fields })
  const parties = () => listRecords(p.root, "booking").records.map((r) => r.fields.party)
  return { ...p, writer, book, set, parties }
}

const full = { code: "out_of_range" }

describe("share_of", () => {
  test("a kind that names what is not there does not load, and says which", () => {
    for (const [fields, said] of [
      ["sitting: { type: link, kind: sitting }\n  party: { type: string, share_of: { link: sitting, field: places } }", /only goes with `type: number`/],
      ["party: { type: number, share_of: { link: sitting, field: places } }", /names no link field of one record/],
      ["sitting: { type: link, kind: sitting, many: true }\n  party: { type: number, share_of: { link: sitting, field: places } }", /names no link field of one record/],
      ["sitting: { type: link, kind: sitting }\n  party: { type: number, share_of: { link: sitting, field: seats } }", /kind "sitting" has no number field "seats"/],
      ["sitting: { type: link, kind: sitting }\n  party: { type: number, share_of: { link: sitting, field: places, except: [gone] } }", /"gone" is not a status of booking/],
      ["sitting: { type: link, kind: sitting }\n  party: { type: number, share_of: { link: sitting } }", /field: is required/],
    ] as const) {
      const p = place()
      p.write(".flows/kinds/booking.yaml", `version: 1\nprefix: BKG\nstatuses: [booked]\nfields:\n  ${fields}\n`)
      const kind = loadKinds(p.root).find((k) => k.name === "booking")!
      assert.equal(kind.def, undefined, fields)
      assert.match(kind.problems.map((x) => `${x.path}: ${x.message}`).join("\n"), said, fields)
    }
  })

  test("the last place goes to one of two, and what is left is named", () => {
    const p = place()
    p.book(8)
    assert.throws(() => p.book(3), { ...full, message: 'field "party": SIT-1 has 10 in "places" and other records take 8 of it, so at most 2 fits here: not 3. Nothing was written.' })
    p.book(2)
    assert.throws(() => p.book(1), { ...full, message: /nothing is left: not 1/ })
    assert.deepEqual(p.parties(), [8, 2])
  })

  test("a status left out counts nothing, and leaving it counts again", () => {
    const p = place()
    p.book(10)
    p.book(4, { status: "waiting" })
    assert.throws(() => updateRecord(p.writer(), "booking", "BKG-2", { status: "booked" }), full)
    updateRecord(p.writer(), "booking", "BKG-1", { status: "cancelled" })
    assert.equal(updateRecord(p.writer(), "booking", "BKG-2", { status: "booked" }).status, "booked")
    assert.throws(() => updateRecord(p.writer(), "booking", "BKG-1", { status: "booked" }), full)
  })

  test("lowering the limit below what is taken is allowed; then a share only stays or goes down", () => {
    const p = place()
    p.book(6)
    p.book(4)
    p.set("SIT-1", { places: 5 })
    assert.throws(() => p.book(1), full)
    assert.throws(() => p.set("BKG-1", { party: 7 }), { ...full, message: /at most 6 fits here: not 7/ })
    assert.equal(p.set("BKG-1", { note: "window" }).fields.note, "window")
    assert.equal(p.set("BKG-1", { party: 6 }).fields.party, 6)
    assert.equal(p.set("BKG-1", { party: 2 }).fields.party, 2)
  })

  test("add is held to it, and so is moving a record to another linked one", () => {
    const p = place()
    createRecord(p.writer(), "sitting", { title: "Sat", fields: { places: 2 } })
    p.book(9)
    const once = { source: { run: "r-1", node: "more", visit: 1 }, since: 1, note: () => {} }
    assert.throws(() => addToRecord(p.writer(), "booking", "BKG-1", { party: 2 }, {}, once), full)
    assert.equal(addToRecord(p.writer(), "booking", "BKG-1", { party: 1 }, {}, once).fields.party, 10)
    assert.throws(() => p.set("BKG-1", { sitting: "SIT-2" }), full)
    assert.equal(p.set("BKG-1", { sitting: "SIT-2", party: 2 }).fields.sitting, "SIT-2")
  })

  test("a linked record without the number sets no limit; a value that is no number is not guessed", () => {
    const p = place(null)
    p.book(500)
    assert.equal(p.parties()[0], 500)
    p.set("SIT-1", { places: 600 })
    const file = join(p.root, ".flows/records/booking/BKG-1.md")
    p.write(".flows/records/booking/BKG-1.md", readFileSync(file, "utf8").replace("party: 500", "party: many"))
    assert.throws(() => p.book(1), { code: "invalid_record", message: /BKG-1\.md has "many" in "party"/ })
    p.write(".flows/records/booking/BKG-1.md", "not a record")
    assert.throws(() => p.book(1), { code: "invalid_record", message: /cannot be read/ })
  })

  const FLOW = `version: 1
inputs: { party: { type: number, default: 6 } }
nodes:
  take: { type: record, action: create, kind: booking, fields: { title: Run, sitting: SIT-1, party: "{{ inputs.party }}" } }
  more: { type: record, action: create, kind: booking, key: title, fields: { title: Kept, sitting: SIT-1, party: 4 } }
edges: [take -> more]
`

  test("two runs cannot both take it, and a run made again does not count its own record twice", async () => {
    const p = place(10, { take: FLOW })
    const engine = await p.engine()
    const first = await finished(engine, await start(engine, "take"))
    assert.equal(first.status, "succeeded", JSON.stringify(first.error))
    const second = await finished(engine, await start(engine, "take"))
    assert.deepEqual([second.status, second.nodes.take!.error?.code], ["failed", "out_of_range"])
    await engine.apply({ type: "retry", run: first.id, node: "take", resend: true })
    const again = await finished(engine, first.id)
    assert.equal(again.status, "succeeded", JSON.stringify(again.error))
    assert.deepEqual(p.parties(), [6, 4])
  })

  test("an import counts its own rows, and writes nothing when one does not fit", () => {
    const p = place()
    p.book(5)
    const rows = [4, 3, 1].map((party, i) => ({ row: i + 2, values: { title: `r${i}`, sitting: "SIT-1", party } }))
    const plan = planImport({ root: p.root, kinds: loadKinds(p.root), kind: "booking", rows })
    assert.deepEqual(plan.map((r) => r.action), ["create", "refused", "create"])
    assert.match(plan[1]!.message!, /at most 1 fits here: not 3\.$/)
    const refused = applyImport(p.root, { type: "import", kind: "booking", rows }, new Date())
    assert.equal(refused.ok, false)
    assert.deepEqual(p.parties(), [5])
    // What an earlier row gives back is there for a later one.
    const moved = [{ row: 2, values: { id: "BKG-1", party: 1 } }, { row: 3, values: { title: "n", sitting: "SIT-1", party: 9 } }]
    assert.equal(applyImport(p.root, { type: "import", kind: "booking", key: "id", rows: moved }, new Date()).ok, true)
    assert.deepEqual(p.parties(), [1, 9])
  })

  test("merging two linked records turns every link, and says what is over", () => {
    const p = place()
    createRecord(p.writer(), "sitting", { title: "Fri again", fields: { places: 10 } })
    p.book(8)
    p.book(6, { sitting: "SIT-2" })
    const merged = mergeRecords(p.writer(), "SIT-1", "SIT-2")
    assert.equal(merged.links, 1)
    assert.deepEqual(merged.left, ['SIT-1 has 10 in "places", and the records linked to it now take 14 in "party": nothing more fits until some give theirs back'])
    assert.deepEqual(listRecords(p.root, "booking").records.map((r) => r.fields.sitting), ["SIT-1", "SIT-1"])
    assert.throws(() => p.book(1), full)
  })

  test("merging two records that take a share is never refused for it", () => {
    const p = place()
    createRecord(p.writer(), "booking", { title: "x", fields: { party: 4 } })
    createRecord(p.writer(), "booking", { title: "x", fields: { sitting: "SIT-1" } })
    p.book(10)
    const merged = mergeRecords(p.writer(), "BKG-2", "BKG-1")
    assert.equal(merged.left.length, 1)
    assert.match(merged.left[0]!, /take 14 in "party"/)
  })

  test("renaming the number that is shared is refused while another kind names it", () => {
    const p = place()
    const source = kindSource(p.root, "sitting")!
    const done = applyKind(p.root, { type: "kind", kind: "sitting", source: source.replace("places:", "seats:"), base: createHash("sha256").update(source).digest("hex"), moves: { fields: { places: "seats" } } }, new Date())
    assert.equal(done.ok, false)
    assert.match(done.ok ? "" : done.message, /kind "booking" would no longer load: .*no number field "places"/)
    assert.equal(kindSource(p.root, "sitting"), source)
  })
})

test("records check says which record others take too much of, after a file was edited by hand", () => {
  const p = place(10)
  p.book(6)
  p.book(4)
  p.book(9, { status: "waiting" })
  assert.deepEqual(overShared(p.root, loadKinds(p.root)), [])
  const file = join(p.root, ".flows/records/booking/BKG-2.md")
  p.write(".flows/records/booking/BKG-2.md", readFileSync(file, "utf8").replace("party: 4", "party: 5"))
  const [found, ...more] = overShared(p.root, loadKinds(p.root))
  assert.deepEqual([more.length, found!.id, found!.kind, found!.severity], [0, "SIT-1", "sitting", "warning"])
  assert.match(found!.message, /^10 in "places", and the booking records linked to it take 11 in "party"/)
})
