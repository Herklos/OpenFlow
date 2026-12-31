// A command without `{model}` is one program, whatever models the config names for it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { nodeDetail, stopDetail } from "../../../apps/openflow/src/model/node-text.ts"
import { familyWarnings, independenceNotes } from "../../../src/flow/catalog/check.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { proposalLines } from "../../../src/flow/run/proposals/words.ts"
import { digest } from "../../../src/flow/stats/digest.ts"
import type { NodeState } from "../../../src/flow/types.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { finished, project, send, start } from "../run/helpers.ts"

const BARE = "one: { type: command, command: [prog], sandbox: false }"
const PASSED = `one: { type: command, command: [prog, "--model={model}"], sandbox: false }`
const config = (one: string, rest = "") => `version: 1\nproviders:\n  ${one}\n  two: { type: command, command: [other], sandbox: false }\n  open: { type: mock }\n${rest}`

const pair = (author: string, reviewer: string, builder = "model: xai/grok-4.7", judge = "model: openai/gpt-6") => `version: 1
nodes:
  build: { type: agent, provider: ${author}, prompt: go, ${builder} }
  review: { type: agent, provider: ${reviewer}, prompt: go, ${judge}, independent_of: build }
edges: [build -> review]
`

function setup(flows: Record<string, string>, one = BARE, rest = "") {
  const p = project(flows)
  p.write(".flows/config.yaml", config(one, rest))
  const engine = () => p.engine({ providers: new Map(["one", "two", "open"].map((name) => [name, p.fake])) })
  const said = () => {
    const { config: read } = loadConfig(p.root)
    return Object.fromEntries(loadFlows(p.root, read).map((f) => [f.name, { warnings: familyWarnings(p.root, read, f).map((w) => w.message).join(), notes: independenceNotes(p.root, read, f).length }]))
  }
  return { ...p, engine, said }
}

test("author and reviewer on one command without {model} are refused at both levels, and validate says it first", async () => {
  const flows = { same: pair("one", "one"), fallback: pair("one", "one", undefined, "model: openai/gpt-6, fallback_models: [mistral/large]"), nameless: pair("one", "one", "retry: 0", "retry: 0") }
  for (const [rest, code] of [["", "same_family"], ["independence: model\n", "same_model"]] as const) {
    const p = setup(flows, BARE, rest)
    const e = await p.engine()
    for (const name of Object.keys(flows)) {
      const { warnings, notes } = p.said()[name]!
      assert.match(warnings, new RegExp(`both run on "one", whose command has no \\{model\\}.*refused \\(${code}\\).*put \\{model\\} in the command, or use another provider`), name)
      assert.equal(notes, 0)
      p.fake.calls = []
      const state = await finished(e, await start(e, name))
      assert.equal(state.error?.code, code, name)
      assert.match(state.error!.message, /"build" both run on "one", whose command has no \{model\}.*Put \{model\} in the command, or use another provider/)
      assert.deepEqual(p.fake.calls.map((c) => c.node), ["build"], "the review is not paid for")
    }
  }
})

test("a command with {model}, two commands, and another provider are judged by their names as before", async () => {
  const flows = { same: pair("one", "one"), two: pair("one", "two"), other: pair("one", "open"), alike: pair("one", "two", undefined, "model: xai/grok-4.7") }
  const passed = setup(flows, PASSED)
  const e = await passed.engine()
  assert.equal(passed.said().same!.warnings, "")
  const state = await finished(e, await start(e, "same"))
  assert.equal(state.status, "succeeded", JSON.stringify(state.error))
  assert.equal("model_unused" in state.nodes.build!.attempts[0]!, false)

  const bare = setup(flows)
  const b = await bare.engine()
  for (const name of ["two", "other"]) {
    assert.equal(bare.said()[name]!.warnings, "", name)
    assert.equal((await finished(b, await start(b, name))).status, "succeeded", name)
  }
  assert.match(bare.said().alike!.warnings, /only have models of xai/)
  assert.match((await finished(b, await start(b, "alike"))).error!.message, /are both xai/)
})

test("putting {model} in the command does not vouch for what was written before", async () => {
  for (const rest of ["", "independence: model\n"]) {
    const p = setup({ same: pair("one", "one") }, BARE, rest)
    const e = await p.engine()
    const run = await start(e, "same")
    await finished(e, run)
    p.write(".flows/config.yaml", config(PASSED, rest))
    await send(e, { type: "retry", run })
    const again = await finished(e, run)
    assert.match(again.error?.message ?? again.status, /"build" ran on "one" when its command had no \{model\}.*run "build" again \(retry <run> build\)/)
    // What the message says to do works, in the same run.
    await send(e, { type: "retry", run, node: "build" })
    const redone = await finished(e, run)
    assert.equal(redone.status, "succeeded", redone.error?.message)
    assert.equal(redone.nodes.build!.attempts.length, 2)
    // A new run is written by the model it names.
    assert.equal((await finished(e, await start(e, "same"))).status, "succeeded")
  }
})

test("a name the bare command was given does not count once the author has run again", async () => {
  const rest = "independence: model\n"
  const p = setup({ nameless: pair("one", "one", "retry: 0") }, BARE, rest)
  const e = await p.engine()
  const run = await start(e, "nameless")
  assert.equal((await finished(e, run)).error!.code, "same_model")
  p.write(".flows/config.yaml", config(PASSED.replace("type: command", "type: command, model: xai/grok-4.7"), rest))
  await send(e, { type: "retry", run, node: "build" })
  const redone = await finished(e, run)
  assert.equal(redone.status, "succeeded", redone.error?.message)
})

test("items kept from the bare command stay refused, also when they moved, until every item has run again", async () => {
  const flow = pair("one", "one", "model: xai/grok-4.7, retry: 0, for_each: { items: \"nodes.list.output.items\" }")
    .replace("prompt: go", 'prompt: "do {{item}}"')
    .replace("nodes:\n", "nodes:\n  list: { type: agent, provider: open, prompt: go, output: { type: object, properties: { items: { type: array } } } }\n").replace("edges: [", "edges: [list -> build, ")
  for (const rest of ["", "independence: model\n"]) {
    const p = setup({ each: flow }, BARE, rest)
    const e = await p.engine()
    let items = ["a", "b"]
    let down = true
    p.fake.script = (r) => (r.node === "list" ? JSON.stringify({ items }) : r.prompt.includes("do a") && down ? new Error("down") : "ok")
    const run = await start(e, "each")
    assert.equal((await finished(e, run)).error!.node, "build")
    down = false
    items = ["b", "a"]
    p.write(".flows/config.yaml", config(PASSED, rest))
    await send(e, { type: "retry", run, node: "list" })
    const kept = await finished(e, run)
    assert.equal(kept.nodes.build!.attempts.length, 3, "b is kept, at another place")
    assert.match(kept.error?.message ?? kept.status, /run every item of "build" again \(retry <run> build --all\)/)
    await send(e, { type: "retry", run, node: "build", all: true })
    const redone = await finished(e, run)
    assert.equal(redone.status, "succeeded", redone.error?.message)
  }
})

test("the name in the config is not shown as the model that answered", async () => {
  const p = setup({ two: pair("one", "open") })
  const e = await p.engine()
  const id = await start(e, "two")
  const run = await finished(e, id)
  assert.equal(readEvents(p.root, id).find((x) => x.type === "attempt_started")!.data.model_unused, true)
  assert.deepEqual(digest(readEvents(p.root, id), id)!.attempts.map((a) => a.model), ["(provider default)", "openai/gpt-6"])
  const build = run.def.nodes[0]!
  assert.equal(nodeDetail(build, "xai/grok-4.7", true), "one, model not known")
  assert.equal(stopDetail(build, "xai/grok-4.7", true), "one")
  assert.equal(nodeDetail(build, "xai/grok-4.7"), "xai/grok-4.7 via one")
  const picked = { ...run.nodes.build!, proposals: [{ id: "A", index: 0, model: "xai/grok-4.7", picked: true, why: "short" }] } as NodeState
  assert.doesNotMatch(proposalLines(picked).join(), /grok/)
  // A journal from before this has no such mark, and keeps its name.
  const old = { ...picked, attempts: picked.attempts.map(({ model_unused: _, ...a }) => a) }
  assert.match(proposalLines(old).join(), /grok/)
})

test("validate, run and status say it on the command line", (t) => {
  const p = cliProject(t, { same: pair("one", "one"), two: pair("one", "open") })
  p.write(".flows/config.yaml", config("one: { type: command, command: [echo, done], sandbox: false }"))
  assert.match(p.cli(["validate"]).out, /same\.yaml:\d+:\d+: warning: .*whose command has no \{model\}/)
  const refused = p.cli(["run", "same"])
  assert.notEqual(refused.code, 0)
  assert.match(refused.out + refused.err, /same program whatever model is named/)
  assert.equal(p.cli(["run", "two"]).code, 0)
  const id = /^(r-\S+) .* two/m.exec(p.cli(["runs"]).out)![1]!
  const status = p.cli(["status", id]).out
  assert.match(status, /build.*model not known \(its command has no \{model\}\)/)
  assert.doesNotMatch(status, /grok/)
  assert.match(status, /review.*gpt-6/)
})
