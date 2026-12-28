// `independent_of` with one maker: which models count as another one, and what a run says of it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { authorsOf, judge, sameModel } from "../../../src/flow/catalog/independence.ts"
import { familyWarnings, independenceNotes } from "../../../src/flow/catalog/check.ts"
import { checkConfig } from "../../../src/flow/def/config.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { ProviderError, type FlowsConfig, type NodeState } from "../../../src/flow/types.ts"
import { agent, finished, project, start } from "../run/helpers.ts"

const NONE = { families: [] } as unknown as FlowsConfig

test("one model under another name stays one model; another size or version does not", () => {
  const same = [
    ["openrouter/x-ai/grok-4.7", "xai/grok-4.7"],
    ["xai/grok-4.7-latest", "xai/grok-4.7"],
    ["xai/grok-4-latest", "xai/grok-4.7"],
    ["xai/grok-latest", "xai/grok-4.7"],
    ["xai/grok-4-0709", "xai/grok-4"],
    ["mistral/mistral-large-latest", "mistral/mistral-large-2512"],
    ["openai/gpt-6-2026-03-05", "openai/gpt-6"],
    ["google/gemini-3-pro-preview-05-06", "openrouter/google/gemini-3-pro"],
    ["openrouter/anthropic/claude-sonnet-4.5", "anthropic/claude-sonnet-4-5-20250929"],
    ["amazon-bedrock/us.anthropic.claude-sonnet-4-5-20250929-v1:0", "anthropic/claude-sonnet-4-5"],
    ["google-vertex-anthropic/claude-sonnet-4-5@20250929", "anthropic/claude-sonnet-4-5"],
    ["openrouter/openai/gpt-6:thinking", "openai/gpt-6"],
    ["sonnet", "anthropic/claude-sonnet-4-5"],
    ["opus", "openrouter/anthropic/claude-opus-4.1"],
  ]
  for (const [a, b] of same) assert.ok(sameModel(a!, b!) && sameModel(b!, a!), `${a} = ${b}`)
  const two = [
    ["openai/gpt-6", "openai/gpt-6-mini"],
    ["openai/gpt-6", "openai/gpt-6.2"],
    ["openai/gpt-6-latest", "openai/gpt-6-mini"],
    ["xai/grok-4.7", "xai/grok-4.5"],
    ["anthropic/claude-sonnet-4-5", "anthropic/claude-sonnet-4"],
    ["mistral/mistral-medium-latest", "mistral/mistral-large-latest"],
    ["ollama/llama3:8b", "ollama/llama3:70b"],
    ["sonnet", "opus"],
    ["sonnet", "anthropic/claude-opus-5"],
  ]
  for (const [a, b] of two) assert.ok(!sameModel(a!, b!) && !sameModel(b!, a!), `${a} != ${b}`)
})

test("at the level model: unknown makers need different names, and a model nobody named is refused", () => {
  assert.deepEqual(judge("model", "build", "acme/one", "acme/two", NONE), { model: true })
  assert.equal(judge("model", "build", "a/thing", "b/thing", NONE).refused!.code, "same_model")
  assert.match(judge("model", "build", undefined, "xai/grok-4.7", NONE).refused!.message, /name a model for this step/)
  assert.match(judge("model", "build", "xai/grok-4.7", undefined, NONE).refused!.message, /name a model for "build"/)
  assert.equal(judge("maker", "build", "acme/one", "acme/two", NONE).refused!.code, "same_family")
  // Another maker is plain independence at either level.
  assert.deepEqual(judge("model", "build", "openai/gpt-6", "xai/grok-4.7", NONE), {})
})

test("at the level model the author is every model that wrote a part of the work", () => {
  const attempt = (model: string, status: string, output_tokens = 0) => ({ n: 1, started_at: "", status, model, usage: { output_tokens } })
  const state = { model: "c", attempts: [attempt("a", "succeeded"), attempt("down", "failed"), attempt("half", "failed", 9), attempt("c", "succeeded")] } as unknown as NodeState
  assert.deepEqual(authorsOf(state, "maker"), ["c"])
  assert.deepEqual(authorsOf(state, "model"), ["a", "half", "c"])
  assert.deepEqual(authorsOf({ ...state, proposals: [{ id: "a", index: 0, model: "p" }, { id: "b", index: 1, model: "q", picked: true }] }, "model"), ["q"])
  assert.deepEqual(authorsOf(undefined, "model"), [undefined])
})

test("at the level maker the author of a for_each is the last model of each item", () => {
  const attempt = (index: number, model: string, status = "succeeded") => ({ n: 1, index, started_at: "", status, model })
  const state = { model: "openai/b", items: { total: 2, done: 2, failed: 0 }, attempts: [attempt(0, "xai/down", "failed"), attempt(0, "anthropic/a"), attempt(1, "openai/b"), attempt(2, "mistral/old")] } as unknown as NodeState
  assert.deepEqual(authorsOf(state, "maker"), ["anthropic/a", "openai/b"])
})

test("the map form of independent_of and independence: of the config are read, and mistakes are named", () => {
  const p = project({
    good: `version: 1\nnodes:\n  build: ${agent()}\n  review: ${agent("independent_of: { nodes: build, at_least: model }")}\nedges: [build -> review]\n`,
    bad: `version: 1\nnodes:\n  build: ${agent()}\n  review: ${agent("independent_of: { at_least: family, node: build }")}\nedges: [build -> review]\n`,
  })
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  const review = flows.find((f) => f.name === "good")!.def!.nodes[1] as { independent_of: string[]; independent_at_least?: string }
  assert.deepEqual([review.independent_of, review.independent_at_least], [["build"], "model"])
  const said = flows.find((f) => f.name === "bad")!.problems.map((x) => `${x.path}: ${x.message}`).join("\n")
  assert.match(said, /independent_of\.node: unknown/)
  assert.match(said, /independent_of\.nodes: names the steps/)
  assert.match(said, /independent_of\.at_least: must be one of maker, model/)
  assert.equal(checkConfig("version: 1\nindependence: model\n").config.independence, "model")
  assert.match(checkConfig("version: 1\nindependence: family\n").problems[0]!.message, /one of maker, model/)
})

const pair = (reviewer: string, rest = "", builder = "model: xai/grok-4.7") => `
version: 1
nodes:
  build: ${agent(builder)}
  review: ${agent(`${reviewer}, independent_of: ${rest || "build"}`)}
edges: [build -> review]
`

test("a run accepts another model of the maker, says so, and refuses the same model", async () => {
  const p = project({
    other: pair("model: xai/grok-4.5"),
    same: pair("model: openrouter/x-ai/grok-4.7, effort: low"),
    strict: pair("model: xai/grok-4.5", "{ nodes: build, at_least: maker }"),
    apart: pair("model: openai/gpt-6"),
    fallback: pair("model: xai/grok-4.7, fallback_models: [xai/grok-4.5]"),
    moved: pair("model: xai/grok-4.5", "build", "model: xai/grok-4.7, fallback_models: [xai/grok-4.5]"),
  }, "independence: model\n")
  const e = await p.engine()
  const run = async (name: string) => {
    const id = await start(e, name)
    return { id, state: await finished(e, id) }
  }
  const other = await run("other")
  assert.equal(other.state.status, "succeeded", JSON.stringify(other.state.error))
  assert.equal(other.state.nodes.review!.independence, "model")
  assert.equal(other.state.nodes.build!.independence, undefined)
  assert.equal(readEvents(p.root, other.id).find((x) => x.type === "attempt_finished" && x.data.node === "review")!.data.independence, "model")
  assert.equal((await run("same")).state.error!.code, "same_model")
  assert.equal((await run("strict")).state.error!.code, "same_family")
  assert.equal((await run("apart")).state.nodes.review!.independence, undefined)
  const fallback = (await run("fallback")).state
  assert.deepEqual([fallback.status, fallback.nodes.review!.model], ["succeeded", "xai/grok-4.5"])
  // The author fell back to the reviewer's model: that model wrote the work, so it may not review it.
  p.fake.script = (r) => (r.node === "build" && r.model === "xai/grok-4.7" ? new ProviderError("down", "down", "provider") : "ok")
  assert.equal((await run("moved")).state.error!.code, "same_model")
})

test("without independence: in the config, one maker is refused as before, and a flow can accept it", async () => {
  const p = project({ plain: pair("model: xai/grok-4.5"), own: pair("model: xai/grok-4.5", "{ nodes: [build], at_least: model }") })
  const e = await p.engine()
  assert.equal((await finished(e, await start(e, "plain"))).error!.code, "same_family")
  assert.equal((await finished(e, await start(e, "own"))).status, "succeeded")
})

test("validate warns of a review that must fail and only notes one that another model covers", () => {
  const flows = { other: pair("model: xai/grok-4.5"), same: pair("model: openrouter/x-ai/grok-4.7") }
  const said = (extra: string) => {
    const p = project(flows, extra)
    const config = loadConfig(p.root).config
    return Object.fromEntries(loadFlows(p.root, config).map((f) => [f.name, {
      warnings: familyWarnings(p.root, config, f).map((w) => w.message).join(),
      notes: independenceNotes(p.root, config, f).map((n) => n.message).join(),
    }]))
  }
  const model = said("independence: model\n")
  assert.equal(model.other!.warnings, "")
  assert.match(model.other!.notes, /"review" reviews "build" with another model of the same maker: xai\/grok-4\.5 after xai\/grok-4\.7/)
  assert.match(model.same!.warnings, /will be refused \(same_model\)/)
  assert.equal(model.same!.notes, "")
  const maker = said("")
  assert.match(maker.other!.warnings, /same_family.*independence: model/)
  assert.equal(maker.other!.notes, "")
  assert.doesNotMatch(maker.same!.warnings, /independence: model/)
})
