import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { spawnSync } from "node:child_process"

const MAIN = join(import.meta.dirname, "../../../src/flow/cli/main.ts")

function project(t: { after(fn: () => void): void }, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "openflow-records-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}

const KIND = "version: 1\nprefix: INV\nstatuses: [ { id: open }, { id: paid, done: true } ]\nfields:\n  amount: { type: number }\n  due: { type: string, format: date }\n"
const FLOW = `version: 1
nodes:
  late: { type: record, action: find, kind: invoice, where: "record.status == 'open' && record.due < today()" }
  pay: { type: record, action: update, kind: invoice, record: "{{ nodes.late.output[0].id }}", fields: { status: paid } }
edges: [ late -> pay ]
outputs: { total: "sum(pluck(nodes.late.output, 'amount'))", paid: nodes.pay.output.status }
`
const cases = (records: string) => `version: 1
cases:
  - name: pays the late one
    now: 2026-03-10
    ${records}
    expect: { status: succeeded, outputs: { paid: paid } }
`

test("a case has its own records, and never the project's", (t) => {
  const root = project(t, {
    ".flows/config.yaml": "version: 1\n",
    ".flows/kinds/invoice.yaml": KIND,
    ".flows/flows/pay.yaml": FLOW,
    ".flows/records/invoice/INV-1.md": "broken",
    ".flows/tests/pay.yaml": cases("records: { invoice: [ { title: Later, amount: 5, due: 2026-04-01 }, { title: Paper, amount: 40, due: 2026-03-01 } ] }"),
  })
  const run = () => spawnSync(process.execPath, [MAIN, "test"], { cwd: root, encoding: "utf8" })
  const done = run()
  assert.equal(done.status, 0, done.stdout + done.stderr)
  writeFileSync(join(root, ".flows/tests/pay.yaml"), cases("records: { invoice: [ { title: X, amount: many } ] }"))
  const wrong = run()
  assert.equal(wrong.status, 1)
  assert.match(wrong.stdout + wrong.stderr, /records: .*amount/)
})

test("a case can say what the records are like afterwards", (t) => {
  const given = "records: { invoice: [ { title: Paper, amount: 40, due: 2026-03-01 } ] }"
  const expecting = (records: string) => cases(given).replace("outputs: { paid: paid }", `records: ${records}`)
  const root = project(t, { ".flows/config.yaml": "version: 1\n", ".flows/kinds/invoice.yaml": KIND, ".flows/flows/pay.yaml": FLOW })
  const run = (records: string) => {
    mkdirSync(join(root, ".flows/tests"), { recursive: true })
    writeFileSync(join(root, ".flows/tests/pay.yaml"), expecting(records))
    const done = spawnSync(process.execPath, [MAIN, "test"], { cwd: root, encoding: "utf8" })
    return { code: done.status, out: done.stdout + done.stderr }
  }
  const good = run("{ invoice: [ { id: INV-1, status: paid, amount: 40 } ] }")
  assert.equal(good.code, 0, good.out)
  const wrong = run("{ invoice: [ { id: INV-1, status: open } ] }")
  assert.equal(wrong.code, 1)
  assert.match(wrong.out, /records\.invoice\[0\][\s\S]*paid/)
  assert.match(run("{ invoice: [] }").out, /records\.invoice[\s\S]*none/)
  assert.match(run("{ invoice: [ { stauts: paid } ] }").out, /no field "stauts"/)
})
