import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { checkTable, tableFromCsv, tableToCsv } from "../../../src/flow/files/table/field.ts"
import { tableArgument, editTable } from "../../../src/flow/files/table/terminal.ts"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import type { FileColumn, InputSpec } from "../../../src/flow/types.ts"
import { finished, project, send, start } from "../run/helpers.ts"

const columns: FileColumn[] = [{ name: "item", type: "string" }, { name: "price", type: "number" }]
const spec: InputSpec = { type: "table", columns }

const FLOW = `version: 1
nodes:
  read: { type: set, values: { lines: [{ item: paint, price: "12.5", extra: 1 }] } }
  check:
    type: human
    prompt: Correct them
    fields:
      lines: { type: table, columns: { item: string, price: number }, default: "{{ nodes.read.output.lines }}" }
edges: [read -> check]
outputs: { lines: nodes.check.output.fields.lines }
`

async function asked() {
  const p = project({ f: FLOW })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  return { p, engine, id }
}

describe("table fields", () => {
  test("rows are checked like a CSV read", () => {
    assert.deepEqual(checkTable(columns, [{ item: "a", price: "2" }, { item: 3 }]), { rows: [{ item: "a", price: 2 }, { item: "3", price: null }] })
    assert.match((checkTable(columns, [{ price: "x" }]) as { problem: string }).problem, /row 1, column "price": "x" is not a number/)
    assert.match((checkTable(columns, [{ qty: 1 }]) as { problem: string }).problem, /no column "qty"/)
    assert.deepEqual(tableFromCsv(columns, "item;price\nbrush;3,50\n"), [{ item: "brush", price: 3.5 }])
    assert.equal(tableToCsv(columns, [{ item: "=1+1", price: 2 }]), "item,price\n'=1+1,2\n")
    const strict = [{ name: "sort", type: "string" as const, enum: ["goods"], required: true }]
    assert.deepEqual(checkTable(strict, [{ sort: "goods" }]), { rows: [{ sort: "goods" }] })
    assert.match((checkTable(strict, [{ sort: "" }]) as { problem: string }).problem, /needs a value/)
    assert.match((checkTable(strict, [{ sort: "travel" }]) as { problem: string }).problem, /must be one of goods/)
    assert.throws(() => tableFromCsv(columns, "item,cost\na,1\n"), /no column "cost"/)
  })

  test("the question shows the step's rows in its columns, and takes them as they are", async () => {
    const { engine, id } = await asked()
    assert.deepEqual(engine.get(id)!.nodes.check!.request!.fields.lines!.default, [{ item: "paint", price: 12.5 }])
    await send(engine, { type: "decide", run: id, node: "check", choice: "approve", fields: {} })
    assert.deepEqual((await finished(engine, id)).outputs!.lines, [{ item: "paint", price: 12.5 }])
  })

  test("a gesture gives other rows, and a wrong one is refused", async () => {
    const { engine, id } = await asked()
    const gesture = { type: "decide" as const, run: id, node: "check", choice: "approve" }
    const refused = await engine.apply({ ...gesture, fields: { lines: [{ item: "a", price: "many" }] } })
    assert.match(JSON.stringify(refused), /invalid_fields.*not a number/)
    await send(engine, { ...gesture, fields: { lines: [{ item: "a", price: "4" }] } })
    assert.deepEqual((await finished(engine, id)).outputs!.lines, [{ item: "a", price: 4 }])
  })

  test("an unanswered table is an empty list, and a for_each over it runs nothing", async () => {
    const p = project({ f: FLOW.replace(', default: "{{ nodes.read.output.lines }}" }', " }\n  each: { type: set, for_each: nodes.check.output.fields.lines, values: { a: \"{{ item }}\" } }").replace("edges: [read -> check]", "edges: [read -> check, check -> each]") })
    const engine = await p.engine()
    const id = await start(engine, "f")
    await engine.idle(id)
    await send(engine, { type: "decide", run: id, node: "check", choice: "approve", fields: {} })
    const done = await finished(engine, id)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.deepEqual([done.outputs!.lines, done.nodes.each!.output], [[], []])
  })

  test("the terminal takes a file or an editor", () => {
    const p = project({})
    writeFileSync(join(p.root, "rows.csv"), "item,price\nx,1\n")
    assert.deepEqual(tableArgument("lines", spec, "@rows.csv", p.root), [{ item: "x", price: 1 }])
    assert.throws(() => tableArgument("lines", spec, "@none.csv", p.root), /--field lines: /)
    // With a suffix, `-i` is the same for the sed of Linux and of macOS.
    assert.deepEqual(editTable(spec, "sed -i.bak 's/^x,1/x,9/'", [{ item: "x", price: 1 }]), [{ item: "x", price: 9 }])
    assert.throws(() => editTable(spec, "false", []), /ended with 1/)
  })

  test("only a question has a table, and it needs columns", () => {
    const p = project({
      a: "version: 1\ninputs: { rows: { type: table, columns: [a] } }\nnodes:\n  s: { type: set, values: { a: 1 } }\n",
      b: "version: 1\nnodes:\n  h: { type: human, prompt: p, fields: { rows: { type: table } } }\n",
    })
    const [a, b] = loadFlows(p.root, loadConfig(p.root).config).map((f) => f.problems.map((x) => x.message).join("; "))
    assert.match(a!, /string, number, boolean, json/)
    assert.match(b!, /needs `columns`/)
  })

  test("openflow test answers it", async () => {
    const p = project({ f: FLOW })
    p.write(".flows/tests/f.yaml", "flow: f\ncases:\n  - name: edited\n    nodes:\n      check: { choice: approve, fields: { lines: [{ item: z, price: 2 }] } }\n    expect: { status: succeeded, outputs: { lines: [{ item: z, price: 2 }] } }\n")
    const report = await testFlow(p.root, "f", validFlows(p.root))
    assert.ok(report.cases.every((c) => c.ok), JSON.stringify(report))
  })
})
