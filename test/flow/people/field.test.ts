// `person: true` on a field of a question: the answer names one of `people`, and its id is what is kept.
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows, loadKinds } from "../../../src/flow/def/index.ts"
import type { Engine } from "../../../src/flow/run/index.ts"
import type { Gesture, Json } from "../../../src/flow/types.ts"
import { finished, project, start } from "../run/helpers.ts"

const PEOPLE = `people:
  ana: { name: Ana Silva, groups: [finance] }
  ben: { name: Sam Doe, groups: [finance] }
  cam: { name: Sam Doe }
`
const flow = (extra = "") => `version: 1
nodes:
  ask: { type: human, prompt: Who?, fields: { who: { type: string, person: true${extra} } }, options: [ok, { id: named, requires: [who] }] }
`

const answer = (e: Engine, run: string, who: Json, choice = "ok") => e.apply({ type: "decide", run, node: "ask", choice, fields: { who } } as Gesture)
const kept = async (e: Engine, run: string) => ((await finished(e, run)).nodes.ask!.output as { fields: Record<string, Json> }).fields.who

test("the id or the name of one person is kept as the id", async () => {
  const p = project({ f: flow() }, PEOPLE)
  const e = await p.engine()
  for (const [typed, id] of [["ana", "ana"], ["  ANA silva ", "ana"], ["Ben", "ben"], ["", ""], ["  ", ""]]) {
    const run = await start(e, "f")
    assert.ok((await answer(e, run, typed!)).ok, typed)
    assert.equal(await kept(e, run), id, typed)
  }
})

test("a group, a stranger, a name two have and several names are refused at the field", async () => {
  const p = project({ f: flow() }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "f")
  for (const typed of ["finance", "A. Silva", "sam doe", "ana, ben"]) {
    const result = await answer(e, run, typed)
    assert.deepEqual(!result.ok && [result.error, result.field], ["invalid_fields", "who"], typed)
    assert.equal(!result.ok && result.message, `field "who": "${typed}" does not name one person: give the id or the name of one of Ana Silva (ana), Sam Doe (ben), Sam Doe (cam)`)
  }
  const blank = await answer(e, run, "  ", "named")
  assert.match((!blank.ok && blank.message) || "", /needs the field "who"/)
})

test("at most 20 people are listed", async () => {
  const many = Array.from({ length: 23 }, (_, i) => `  p${i}: {}\n`).join("")
  const p = project({ f: flow() }, `people:\n${many}`)
  const e = await p.engine()
  const result = await answer(e, await start(e, "f"), "zed")
  assert.match((!result.ok && result.message) || "", /p18, p19 and 3 more$/)
})

test("a person added while the question is open can be named", async () => {
  const p = project({ f: flow() }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "f")
  assert.equal((await answer(e, run, "Dee")).ok, false)
  writeFileSync(join(p.root, ".flows/config.yaml"), `version: 1\nproviders: { fake: { type: mock } }\n${PEOPLE}  dee: {}\n`)
  assert.ok((await answer(e, run, "Dee")).ok)
  assert.equal(await kept(e, run), "dee")
})

test("without people, and where nobody answers for themselves (a test case), any text is taken", async () => {
  for (const [config, options] of [["", {}], [PEOPLE, { noPerson: true }]] as const) {
    const p = project({ f: flow() }, config)
    const e = await p.engine(options)
    const run = await start(e, "f")
    assert.ok((await answer(e, run, "A. Silva")).ok)
    assert.equal(await kept(e, run), "A. Silva")
  }
})

test("a proposed value is checked as a typed one, and a due date leaves out one that is nobody", async () => {
  const p = project({ f: flow(', default: "Ana Silva"'), late: `version: 1
nodes:
  ask: { type: human, prompt: Who?, due: 1d, on_due: ok, fields: { who: { type: string, person: true, default: A. Silva }, why: { type: string, default: x } }, options: [ok] }
` }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "f")
  assert.ok((await e.apply({ type: "decide", run, node: "ask", choice: "ok" })).ok)
  assert.equal(await kept(e, run), "ana")
  const late = await start(e, "late")
  await p.clock.advance(2 * 86_400_000)
  assert.deepEqual(((await finished(e, late)).nodes.ask!.output as { fields: Json }).fields, { why: "x" })
})

test("it goes with `type: string` alone, on inputs and the fields of a question, not those of a kind", () => {
  const bad = (text: string) => {
    const p = project({ f: `version: 1\n${text}` })
    return loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`)
  }
  const nodes = (spec: string) => `nodes:\n  ask: { type: human, prompt: Who?, fields: { who: ${spec} } }\n`
  for (const spec of ["{ type: number, person: true }", "{ type: string, format: email, person: true }", "{ type: string, enum: [a], person: true }"]) {
    assert.match(bad(nodes(spec)).join(), /nodes\.ask\.fields\.who\.person: goes with `type: string` alone/, spec)
  }
  assert.deepEqual(bad(`inputs: { who: { type: string, person: true } }\n${nodes("string")}`), [])
  const p = project({})
  p.write(".flows/kinds/thing.yaml", "version: 1\ntitle: Things\nprefix: THI\nstatuses: [{ id: open }]\nfields:\n  who: { type: string, person: true }\n")
  assert.match(JSON.stringify(loadKinds(p.root)), /fields\.who\.person[^}]*only goes on the inputs of a flow and the fields of a question, not on the fields of a kind/)
  assert.deepEqual(bad(nodes("{ type: string, person: true }")), [])
})
