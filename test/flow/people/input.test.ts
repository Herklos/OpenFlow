// `person: true` on an input of a flow: checked where every start passes.
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { problemsOf } from "../../../src/flow/def/auto/warnings.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import type { Engine } from "../../../src/flow/run/index.ts"
import type { Gesture, Json, RunState } from "../../../src/flow/types.ts"
import { project as cli } from "../packs/helpers.ts"
import { finished, project, start } from "../run/helpers.ts"

const PEOPLE = `people:
  ana: { name: Ana Silva, groups: [finance] }
  ben: { name: Sam Doe }
  cam: { name: Sam Doe }
`
const inputs = "inputs: { by: { type: string, person: true, default: \"\" } }\n"
const plain = `version: 1\n${inputs}nodes:\n  say: { type: set, values: { by: "{{ inputs.by }}" } }\n`
const parent = `version: 1
inputs: { who: { type: string, default: "" } }
nodes:
  call: { type: flow, flow: f, inputs: { by: "{{ inputs.who }}" } }
`

const begin = (e: Engine, flow: string, given: Record<string, Json>, trigger?: RunState["trigger"]) => e.apply({ type: "start", flow, inputs: given, ...(trigger ? { trigger } : {}) } as Gesture)
const got = async (e: Engine, result: Awaited<ReturnType<typeof begin>>) => {
  assert.ok(result.ok, JSON.stringify(result))
  return (await finished(e, result.run!)).inputs.by
}

test("a person or an agent gives the id or the name of one person, and the run gets the id", async () => {
  const e = await project({ f: plain }, PEOPLE).engine()
  for (const trigger of [undefined, "agent"] as const) {
    for (const [typed, id] of [["ana", "ana"], [" ANA silva ", "ana"], ["Ben", "ben"], ["", ""]]) assert.equal(await got(e, await begin(e, "f", { by: typed! }, trigger)), id, typed)
    assert.equal(await got(e, await begin(e, "f", {}, trigger)), "")
    for (const typed of ["A. Silva", "finance", "Sam Doe", "owner"]) {
      const no = await begin(e, "f", { by: typed }, trigger)
      assert.deepEqual(!no.ok && [no.error, no.field, no.message], ["invalid_inputs", "by", `inputs.by: "${typed}" does not name one person: give the id or the name of one of Ana Silva (ana), Sam Doe (ben), Sam Doe (cam)`], typed)
    }
  }
})

test("a trigger is not refused: one person becomes the id, the rest is kept", async () => {
  const e = await project({ f: plain }, PEOPLE).engine()
  for (const trigger of ["record", "webhook", "files", "poll", "occurrence", "flow", "git", "schedule"] as const) {
    assert.equal(await got(e, await begin(e, "f", { by: "Ana Silva" }, trigger)), "ana", trigger)
    for (const value of ["owner", "r-20260101-000000-abcdef", "Sam Doe", "finance"]) assert.equal(await got(e, await begin(e, "f", { by: value }, trigger)), value, trigger)
  }
})

test("a called flow is held to it, also with a value a trigger gave the caller", async () => {
  const e = await project({ f: plain, up: parent }, PEOPLE).engine()
  for (const [who, trigger] of [["nobody", undefined], ["owner", "record"]] as const) {
    const run = await begin(e, "up", { who }, trigger)
    assert.ok(run.ok)
    const end = await finished(e, run.run!)
    assert.equal(end.nodes.call!.error?.code, "invalid_inputs", who)
    assert.match(end.nodes.call!.error!.message, /inputs\.by: ".*" does not name one person/)
  }
  const fine = await begin(e, "up", { who: "Ana Silva" })
  assert.ok(fine.ok)
  assert.equal((await finished(e, fine.run!)).status, "succeeded")
})

test("without people, in a test case, any text is taken", async () => {
  for (const [config, options] of [["", {}], [PEOPLE, { noPerson: true }]] as const) {
    const e = await project({ f: plain, up: parent }, config).engine(options)
    assert.equal(await got(e, await begin(e, "f", { by: "A. Silva" })), "A. Silva")
    const up = await start(e, "up", { who: "A. Silva" })
    assert.equal((await finished(e, up)).status, "succeeded")
  }
})

test("a run from before people were named goes on when it is retried", async () => {
  const p = project({
    f: `version: 1\n${inputs}nodes:\n  ask: { type: human, prompt: Go? }\n`,
    up: parent,
  })
  const e = await p.engine()
  const run = await start(e, "up", { who: "A. Silva" })
  await e.idle(run)
  assert.ok((await e.apply({ type: "cancel", run })).ok)
  writeFileSync(join(p.root, ".flows/config.yaml"), `version: 1\nproviders: { fake: { type: mock } }\n${PEOPLE}`)
  const again = await e.apply({ type: "retry", run })
  assert.ok(again.ok, JSON.stringify(again))
  await e.idle(run)
  assert.equal(e.get(run)!.nodes.call!.status, "waiting")
})

test("validate warns of a default that names nobody", () => {
  const p = project({ f: plain.replace('default: ""', "default: A. Silva") }, PEOPLE)
  const found = problemsOf(p.root, loadFlows(p.root, loadConfig(p.root).config)[0]!)
  assert.deepEqual(found.map((x) => [x.severity, x.path]), [["warning", "inputs.by.default"]])
})

test("the command line says it at once", (t) => {
  const p = cli(t)
  p.write(".flows/config.yaml", `version: 1\ndefault_provider: mock\nproviders: { mock: { type: mock } }\n${PEOPLE}`)
  p.write(".flows/flows/f.yaml", plain)
  const no = p.cli("run", "f", "by=A. Silva", "--detach")
  assert.equal(no.code, 1, no.out + no.err)
  assert.match(no.err, /inputs\.by: "A\. Silva" does not name one person[\s\S]*openflow people lists them/)
  assert.equal(p.cli("run", "f", "by=Ana Silva", "--detach").code, 2)
  assert.doesNotMatch(p.cli("run", "f", "by=A. Silva", "--dry").err, /does not name one person/)
})
