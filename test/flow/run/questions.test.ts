import assert from "node:assert/strict"
import { test } from "node:test"
import { errors, parse } from "../def/fixture.ts"
import { project, send, start } from "./helpers.ts"

test("a field default may be a template; one that does not fit is left out", async () => {
  const p = project({ f: `
version: 1
inputs: { who: { type: string } }
nodes:
  draft: { type: set, values: { amount: 120, when: "soon", tags: [a] } }
  ask:
    type: human
    prompt: "ok?"
    fields:
      name: { type: string, default: "{{ inputs.who }}" }
      amount: { type: number, default: "{{ nodes.draft.output.amount }}", required: true }
      due: { type: string, format: date, default: "{{ nodes.draft.output.when }}" }
      text: { type: string, default: "to {{ inputs.who }}" }
      count: { type: number, default: "{{ number(inputs.who) }}" }
      tags: { type: json, default: "{{ nodes.draft.output.tags }}" }
edges: [ draft -> ask ]
` })
  const engine = await p.engine()
  const id = await start(engine, "f", { who: "Ana" })
  await engine.idle(id)
  const fields = engine.needs()[0]!.request.fields
  assert.deepEqual(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.default])), { name: "Ana", amount: 120, due: undefined, text: "to Ana", count: undefined, tags: ["a"] })
  await send(engine, { type: "decide", run: id, node: "ask", choice: "approve", fields: { name: "Bo" } })
  assert.deepEqual((engine.get(id)!.nodes.ask!.output as { fields: unknown }).fields, { name: "Bo", amount: 120, text: "to Ana", tags: ["a"] })
})

test("validate checks a templated default, and on_due needs a written one", () => {
  const flow = parse(`
version: 1
nodes:
  ask:
    type: human
    prompt: "ok?"
    due: 1d
    on_due: reject
    fields:
      a: { type: string, required: true, default: "{{ nodes.gone.output }}" }
`)
  assert.match(errors(flow).join("\n"), /unknown node "gone"/)
  assert.match(errors(flow).join("\n"), /give it a default written out/)
})

const WHEN = `
version: 1
inputs: { amount: { type: number } }
nodes:
  ask:
    type: human
    prompt: "pay?"
    due: 1d
    on_due: pay
    options:
      - { id: pay, when: inputs.amount < 100, recommended: true }
      - { id: hold, when: inputs.amount < 1000 }
`

test("an option whose when is false is not offered, not even to on_due", async () => {
  const p = project({ f: WHEN })
  const engine = await p.engine()
  const small = await start(engine, "f", { amount: 5 })
  const large = await start(engine, "f", { amount: 500 })
  await engine.idle()
  const of = (id: string) => engine.needs().find((n) => n.run === id)!.request
  assert.deepEqual(of(small).options, [{ id: "pay", label: "pay", recommended: true }, { id: "hold", label: "hold" }])
  assert.deepEqual([of(large).options.map((o) => o.id), of(large).on_due], [["hold"], undefined])
  const refused = await engine.apply({ type: "decide", run: large, node: "ask", choice: "pay" })
  assert.ok(!refused.ok && refused.message === "choose one of: hold", JSON.stringify(refused))
  await p.clock.advance(48 * 3_600_000)
  assert.equal(engine.get(small)!.status, "succeeded")
  assert.equal(engine.get(large)!.status, "waiting")
  const none = await start(engine, "f", { amount: 5000 })
  await engine.idle(none)
  assert.equal(engine.get(none)!.error?.code, "no_options")
})

test("validate checks the expression of an option", () => {
  assert.match(errors(parse(WHEN.replace("inputs.amount < 100,", "inputs.amout <,"))).join("\n"), /options\.0\.when/)
})

const NEEDS = `
version: 1
nodes:
  ask:
    type: human
    prompt: "ok?"
    options: [ approve, { id: reject, requires: [reason] } ]
    fields: { reason: { type: string } }
`

test("an option that requires a field is refused without it, before anything is journaled", async () => {
  const p = project({ f: NEEDS })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.deepEqual(engine.needs()[0]!.request.options[1]!.requires, ["reason"])
  const before = engine.get(id)!.seq
  for (const fields of [{}, { reason: "" }]) {
    const refused = await engine.apply({ type: "decide", run: id, node: "ask", choice: "reject", fields })
    assert.ok(!refused.ok && refused.message === '"reject" needs the field "reason" filled in', JSON.stringify(refused))
  }
  assert.equal(engine.get(id)!.seq, before)
  await send(engine, { type: "decide", run: id, node: "ask", choice: "reject", fields: { reason: "late" } })
  assert.equal(engine.get(id)!.status, "succeeded")
})

test("validate checks what an option requires", () => {
  assert.match(errors(parse(NEEDS.replace("[reason]", "[resaon]"))).join("\n"), /no field "resaon", did you mean "reason"/)
  assert.match(errors(parse(NEEDS.replace("    fields", "    due: 1d\n    on_due: reject\n    fields"))).join("\n"), /"reject" requires "reason"/)
})

test("a failed item is named by its key or value, with the index as --index takes it", async () => {
  const p = project({ f: `version: 1
nodes:
  a: { type: script, run: 'test {{ index }} = 0', sandbox: false, for_each: { items: "[{ name: 'x' }, 'inbox/report.csv']" } }
`.replace("[{ name: 'x' }, ", "['ok', ") })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const run = engine.get(id)!
  assert.match(run.error!.message, /^1 of 2 items failed; item 1 \(inbox\/report\.csv\): /)
  assert.equal(run.nodes.a!.failed![0]!.name, "inbox/report.csv")
})

test("a run that a condition stopped says where", async () => {
  const flow = (kind: string) => `version: 1
nodes:
  sort: { type: set, values: { kind: ${kind} } }
  reply: { type: set, values: {} }
edges: [ { from: sort, to: reply, when: "output.kind == 'question'" } ]
`
  const p = project({ odd: flow("other"), met: flow("question") })
  const engine = await p.engine()
  const odd = await start(engine, "odd")
  const met = await start(engine, "met")
  await engine.idle()
  assert.equal(engine.get(odd)!.status, "succeeded")
  assert.equal(engine.get(odd)!.note, `the last node to run was "sort"; not taken: sort -> reply (when output.kind == 'question')`)
  assert.equal(engine.get(met)!.note, undefined)
})
