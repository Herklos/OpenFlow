// Cases that share a scratch project, and test files shared out between processes.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { project } from "../packs/helpers.ts"

const KIND = `version: 1
prefix: NOTE
statuses: [ { id: open } ]
fields: {}
`
const FLOW = `version: 1
nodes:
  save: { type: record, action: create, kind: note, fields: { title: a } }
`
const CASES = `version: 1
cases:
  - name: first
    records: {}
    expect: { records: { note: [ { id: NOTE-1 } ] } }
  - name: second starts empty
    records: {}
    expect: { records: { note: [ { id: NOTE-1 } ] } }
`

describe("openflow test", () => {
  test("a case leaves nothing to the next one, and many files are reported in order", (t) => {
    const p = project(t)
    p.init()
    p.write(".flows/kinds/note.yaml", KIND)
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"]
    for (const name of names) {
      p.write(`.flows/flows/${name}.yaml`, FLOW)
      p.write(`.flows/tests/${name}.yaml`, CASES)
    }
    const run = p.cli("test", "--json")
    assert.equal(run.code, 0, run.out + run.err)
    const report = JSON.parse(run.out)
    assert.deepEqual(report.flows.map((f: { flow: string }) => f.flow), names)
    assert.ok(report.flows.every((f: { cases: { ok: boolean }[] }) => f.cases.length === 2))
    assert.match(p.cli("test").out, /16 passed, 0 failed\n$/)
    assert.equal(p.has(".flows/records"), false)
  })
})
