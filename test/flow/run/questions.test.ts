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
