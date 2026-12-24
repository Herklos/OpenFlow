import assert from "node:assert/strict"
import { test } from "node:test"
import { checkInputs, loadConfig, loadFlows, parseDomain } from "../../../src/flow/def/index.ts"
import { promptSchema } from "../../../src/flow/def/value/look.ts"
import { checkFields } from "../../../src/flow/run/exec/human.ts"
import { errors, parse, project } from "./fixture.ts"

const FLOW = `version: 1
inputs:
  due: { type: string, title: Due date, format: date }
  at: { type: string, format: datetime }
  mail: { type: string, format: email }
  link: { type: string, format: url }
  budget: { type: number, format: money, unit: EUR }
  regions: { type: json, format: list, items: [eu, us] }
nodes:
  draft:
    type: agent
    provider: mock
    prompt: go
    output:
      type: object
      title: Plan
      properties:
        day: { type: string, format: date, description: When }
        cost: { type: number, format: money, unit: EUR }
        tags: { type: array, format: list, items: { type: string, format: markdown } }
  ask: { type: human, prompt: ok, fields: { on: { type: string, title: "On", format: date, required: true } } }
edges: [ draft -> ask ]
`
const CONFIG = { "config.yaml": "version: 1\nproviders:\n  mock: { type: mock }\n" }

test("looks are read on inputs, fields and output schemas", () => {
  const flow = parse(FLOW, CONFIG)
  assert.deepEqual(errors(flow), [])
  assert.deepEqual(flow.def!.inputs.budget, { type: "number", format: "money", unit: "EUR" })
  assert.deepEqual(flow.def!.inputs.regions!.items, ["eu", "us"])
  const [draft, ask] = flow.def!.nodes
  assert.ok(draft!.type === "agent" && ask!.type === "human")
  assert.equal(draft.output!.properties!.tags!.items!.format, "markdown")
  assert.equal(ask.fields.on!.title, "On")

  const shown = promptSchema(draft.output!)
  assert.doesNotMatch(JSON.stringify(shown), /"format"|"unit"/)
  assert.equal(shown.title, "Plan")
  assert.equal(shown.properties!.day!.description, "When (YYYY-MM-DD)")
  assert.equal(shown.properties!.cost!.description, "an amount in EUR")
})

test("a format that is unknown or does not suit the type is an error", () => {
  const bad = parse(`version: 1
inputs:
  a: { type: string, format: colour }
  b: { type: string, format: money }
  c: { type: string, format: list }
  d: { type: string, items: [x] }
  e: { type: number, format: money, unit: euro }
  f: { type: string, format: date, default: "2026-02-30" }
nodes:
  s: { type: script, run: "true", output: { type: object, properties: { x: { type: number, format: date } } } }
`)
  const found = errors(bad)
  assert.match(found[0]!, /^inputs\.a\.format: unknown format "colour": use multiline, markdown, .*, list$/)
  assert.deepEqual(found.slice(1).map((line) => line.split(": ")[0]), ["inputs.b.format", "inputs.c.format", "inputs.d.items", "inputs.e.unit", "inputs.f.default", "nodes.s.output.properties.x.format"])
})

test("dates, addresses and urls given by a person are checked; other formats are not", () => {
  const def = parse(FLOW, CONFIG).def!
  const good = { due: "2028-02-29", at: "2026-03-01T14:30", mail: "a@b.example", link: "https://example.test/x", budget: 3, regions: ["mars"] }
  assert.deepEqual(checkInputs(def, good).problems, [])
  assert.deepEqual(checkInputs(def, { due: "", at: "2026-03-01T14:30:05.5+02:00" }).problems, [])
  const bad = checkInputs(def, { due: "2026-02-29", at: "2026-03-01", mail: "nobody", link: "ftp://x" })
  assert.deepEqual(bad.problems.map((p) => p.path), ["inputs.due", "inputs.at", "inputs.mail", "inputs.link"])
  assert.equal(bad.problems[0]!.message, 'must be a date as YYYY-MM-DD, got "2026-02-29"')

  const ask = def.nodes[1]!
  assert.ok(ask.type === "human")
  assert.deepEqual(checkFields(ask.fields, { on: "soon" }), { problem: 'field "on" must be a date as YYYY-MM-DD, got "soon"' })
  assert.deepEqual(checkFields(ask.fields, { on: "2026-03-01" }), { fields: { on: "2026-03-01" } })
})

const domain = (screens: string, members = "[one, two]") => {
  const p = project({ "flows/one.yaml": "version: 1\nnodes:\n  a: { type: set, values: {} }\n", "flows/two.yaml": "version: 1\nnodes:\n  b: { type: set, values: {} }\n" })
  return parseDomain(`version: 1\nflows: ${members}\nscreens:\n${screens}`, "team", loadFlows(p.root, loadConfig(p.root).config))
}

test("form, documents, calendar, dashboard and card values are read", () => {
  const found = domain(`  - { type: form, flow: one, intro: Hi, submit: Go }
  - { type: documents, value: nodes.a.output.text, name: inputs.x, format: markdown }
  - { type: calendar, date: inputs.due }
  - { type: board, card: [ { title: Cost, value: run.cost_usd, format: money, unit: EUR } ] }
  - { type: dashboard, blocks: [ { screen: documents }, { screen: calendar, width: third } ] }
`)
  assert.deepEqual(found.problems, [])
  const [form, , , board, dashboard] = found.def!.screens
  assert.deepEqual(form, { id: "form", type: "form", flow: "one", intro: "Hi", submit: "Go" })
  assert.deepEqual(board!.type === "board" && board.card, [{ title: "Cost", value: "run.cost_usd", format: "money", unit: "EUR" }])
  assert.deepEqual(dashboard!.type === "dashboard" && dashboard.blocks, [{ screen: "documents", width: "full" }, { screen: "calendar", width: "third" }])
  assert.deepEqual(domain("  - { type: form }\n", "[one]").problems, [])
})

test("mistakes in the new screens are errors", () => {
  const card = Array.from({ length: 7 }, (_, i) => `{ title: T${i}, value: run.id }`).join(", ")
  const found = domain(`  - { type: form }
  - { type: documents, value: "item.x", format: pdf }
  - { type: calendar, date: "a +" }
  - { type: board, card: [ ${card} ] }
  - { type: dashboard, blocks: [ { screen: form }, { screen: dashboard }, { screen: gone, width: huge } ] }
`)
  assert.equal(found.def, undefined)
  assert.deepEqual(found.problems.map((p) => p.path), [
    "screens.0.flow", "screens.1.value", "screens.1.format", "screens.2.date", "screens.3.card",
    "screens.4.blocks.2.width", "screens.4.blocks.0.screen", "screens.4.blocks.1.screen", "screens.4.blocks.2.screen",
  ])
})

test("an empty string to an optional number, date or record input counts as not given", async () => {
  const { checkInputs } = await import("../../../src/flow/def/output.ts")
  const inputs = { n: { type: "number" as const }, d: { type: "string" as const, format: "date" as const, default: "2027-01-01" }, k: { type: "string" as const, kind: "ticket" }, s: { type: "string" as const }, r: { type: "number" as const, required: true } }
  const given = checkInputs({ inputs }, { n: "", d: "", k: "", s: "", r: 1 })
  assert.deepEqual(given, { inputs: { d: "2027-01-01", s: "", r: 1 }, problems: [] })
  assert.match(checkInputs({ inputs }, { r: "" }).problems[0]!.message, /expected number/)
})

test("an input, a field and a kind field may be written as their type", async () => {
  const { inputSpecs } = await import("../../../src/flow/def/spec.ts")
  const { Problems } = await import("../../../src/flow/def/check.ts")
  const problems = new Problems()
  assert.deepEqual(inputSpecs(problems, "inputs", { q: "string", n: "number", j: "json", b: "boolean" }), { q: { type: "string" }, n: { type: "number" }, j: { type: "json" }, b: { type: "boolean" } })
  assert.deepEqual(problems.list, [])
  inputSpecs(problems, "inputs", { q: "text" })
  assert.match(problems.list[0]!.message, /must be a type \(string, number, boolean, json\)/)
})
