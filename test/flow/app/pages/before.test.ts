// What is said before money is spent or work is trusted: usual costs, forecasts, reviews by one maker, shares.
import assert from "node:assert/strict"
import { test } from "node:test"
import { cents, costOf, costSentence, costText } from "../../../../apps/openflow/src/data/cost.ts"
import { readAccess, readApart, writeApart } from "../../../../apps/openflow/src/edit/ui/steps/apart.ts"
import { deleteNode, renameNode } from "../../../../apps/openflow/src/edit/model/nodes.ts"
import { atField, besideField } from "../../../../apps/openflow/src/forms/at-field.ts"
import { linksOf, numbersOf } from "../../../../apps/openflow/src/kind-edit/shares.ts"
import { fieldsOf, removeField, renameField, setShape, setStatus } from "../../../../apps/openflow/src/kind-edit/model.ts"
import { before, reviewNote } from "../../../../apps/openflow/src/screens/model/review.ts"
import { forecastText, passText, warnOptions, willPass } from "../../../../apps/openflow/src/settings/spending.ts"
import type { RunState } from "../../../../src/flow/types.ts"
import type { KindsPayload, LimitRow } from "../../../../src/flow/web/contract.ts"

test("what a run usually costs", () => {
  assert.deepEqual([0, 0.0004, 0.012, 0.05, 1.5].map(cents), ["$0", "under $0.001", "$0.012", "$0.05", "$1.50"])
  assert.equal(costOf({ name: "a" }), undefined, "too little history")
  assert.equal(costText({ runs: 9, median_usd: 0.05, high_usd: 0.31 }), "Usually $0.05")
  assert.equal(costText({ runs: 9, median_usd: 0, high_usd: 0.31 }), "Usually free, at times $0.31")
  assert.match(costSentence({ runs: 9, median_usd: 0.05, high_usd: 0.31 }), /about \$0\.05, and nine of ten stay under \$0\.31\. This is from 9 runs/)
  assert.doesNotMatch(costSentence({ runs: 9, median_usd: 0.05, high_usd: 0.05 }), /nine of ten/)
})

const row = (over: object) => ({ level: "flow", name: "a", title: "Alpha", day_cost_usd: 1, spent: 0.2, left: 0.8, unknown: 0, base: "", ...over }) as LimitRow
test("a cap on its way to be reached", () => {
  assert.equal(willPass(row({})), false, "no forecast")
  assert.equal(willPass(row({ forecast_usd: 1.2 })), true)
  assert.equal(willPass(row({ forecast_usd: 1.2, spent: 1 })), false, "reached already, and said so")
  assert.equal(willPass(row({ forecast_usd: 9, day_cost_usd: null })), false)
  assert.equal(forecastText(row({ forecast_usd: 1.2 })), "About $1.20 by midnight")
  assert.equal(forecastText(row({ forecast_usd: 0.2 })), "", "it only repeats what is spent")
  assert.equal(passText([row({})]), "")
  assert.match(passText([row({ forecast_usd: 2 }), row({ title: "Beta", forecast_usd: 2 })]), /^Alpha and Beta will probably reach their caps/)
  assert.deepEqual(warnOptions(0.75).map((o) => o.value), ["0.5", "0.75", "0.8", "0.9", "0"])
})

test("a review by another model of the same maker is said where its result is judged", () => {
  const run = { def: { nodes: [{ id: "write" }, { id: "review", title: "Review" }, { id: "merge" }, { id: "other" }], edges: [{ from: "write", to: "review" }, { from: "review", to: "write" }, { from: "review", to: "merge" }] }, nodes: { review: { independence: "model" }, write: {} } } as unknown as RunState
  assert.deepEqual(before(run, "merge").map((n) => n.id), ["review", "write"])
  assert.match(reviewNote(run, "merge"), /^Review: checked by another model of the same maker/)
  assert.equal(reviewNote(run, "other"), "")
  assert.equal(reviewNote(undefined, "merge"), "")
})

test("the rules of a step are read in every way they can be written", () => {
  assert.deepEqual(readApart("build"), { nodes: ["build"], atLeast: "" })
  assert.deepEqual(readApart({ nodes: ["a", "b"], at_least: "model" }), { nodes: ["a", "b"], atLeast: "model" })
  assert.equal(writeApart([], "model"), undefined)
  assert.equal(writeApart(["build"], ""), "build")
  assert.deepEqual(writeApart(["a", "b"], "maker"), { nodes: ["a", "b"], at_least: "maker" })
  assert.deepEqual(readAccess({ files: ["docs/**"] }), { access: "files", files: ["docs/**"] })
  assert.deepEqual(readAccess("none"), { access: "none", files: [] })
  assert.deepEqual(readAccess(undefined), { access: "", files: [] })
})

test("a refusal goes to its field, or stays under the form", () => {
  let errors = {}
  const place = atField({ seats: { type: "number" } }, (next) => { errors = next })
  assert.equal(place("toString", "no"), false)
  assert.equal(place("seats", "2 are left"), true)
  assert.deepEqual(errors, { seats: "2 are left" })
  assert.equal(besideField("seats", 'field "seats": the sitting is full'), "The sitting is full")
  assert.equal(besideField("seat", "inputs.seat: SEA-1 is not one to choose"), "SEA-1 is not one to choose")
  assert.equal(besideField("seat", "inputs.other: no"), "inputs.other: no")
})

const FLOW = `nodes:
  build: { type: agent, prompt: a }
  model: { type: agent, prompt: b }
  review: { type: agent, prompt: c, access: { files: ["{{ nodes.build.output.path }}"] }, independent_of: { nodes: [build, model], at_least: model } }
edges: []
`
test("a renamed or removed step is followed in the long form of the rules too", () => {
  const renamed = renameNode(renameNode(FLOW, "build", "make"), "model", "second")
  assert.match(renamed, /independent_of: \{ nodes: \[ ?make, second ?\], at_least: model \}/)
  assert.match(renamed, /nodes\.make\.output\.path/)
  const fewer = deleteNode(FLOW, "build", false)
  assert.match(fewer, /independent_of: \{ nodes: \[ ?model ?\], at_least: model \}/)
  assert.doesNotMatch(deleteNode(fewer, "model", false), /independent_of/)
  const one = FLOW.replace("nodes: [build, model]", "nodes: build")
  assert.match(renameNode(one, "build", "make"), /independent_of: \{ nodes: make, at_least: model \}/)
  assert.doesNotMatch(deleteNode(one, "build", false), /independent_of/)
})

const KIND = `title_field: name
after: day
fields:
  name: { type: string }
  sitting: { type: link, kind: sitting }
  day: { type: string, format: date }
  seats: { type: number, share_of: { link: sitting, field: places } }
`
test("a share of a linked record, also after a rename", () => {
  const kinds = [{ name: "sitting", def: { fields: { places: { type: "number" }, room: { type: "string" } } } }] as unknown as KindsPayload["kinds"]
  assert.deepEqual(numbersOf("sitting", kinds), [{ name: "places", title: "Places" }])
  const fields = fieldsOf({ fields: { sitting: { type: "link", kind: "sitting" }, all: { type: "link", kind: "sitting", many: true }, seats: { type: "number" } } })
  assert.deepEqual(linksOf(fields, kinds).map((l) => l.name), ["sitting"])
  assert.match(renameField(KIND, "sitting", "service"), /share_of: \{ link: service, field: places \}/)
  assert.match(renameField(KIND, "day", "date"), /^after: date$/m)
})

test("a share goes with the number, and follows the statuses it leaves out", () => {
  const spec = { type: "number", share_of: { link: "sitting", field: "places" } }
  assert.doesNotMatch(setShape(KIND, "seats", spec, "text"), /share_of/)
  assert.match(removeField(KIND, "sitting"), /share_of/, "the error says what is missing, and nothing is dropped in silence")
  for (const except of ["[held, off]", "off"]) {
    const kind = `statuses: [held, off]\n${KIND.replace("field: places", `field: places, except: ${except}`)}`
    assert.match(setStatus(kind, 1, "id", "cancelled"), except === "off" ? /except: \[ ?cancelled ?\]/ : /except: \[ ?held, cancelled ?\]/)
    assert.match(setStatus(kind, 0, "title", "Kept"), /off/)
  }
})
