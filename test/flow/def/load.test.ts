import assert from "node:assert/strict"
import { test } from "node:test"
import { checkInputs, loadConfig, loadFlow, loadFlows, validateOutput } from "../../../src/flow/def/index.ts"
import type { OutputSchema } from "../../../src/flow/types.ts"
import { errors, parse, project } from "./fixture.ts"

test("config defaults", () => {
  const { root } = project()
  const { config, problems } = loadConfig(root)
  assert.deepEqual(problems, [])
  assert.deepEqual([config.max_runs, config.max_executions, config.runs.keep_days, config.sandbox.network], [4, 4, 30, "allow"])
  assert.deepEqual(config.providers, { opencode: { type: "opencode" } })
})

test("config is read, and bad values are reported and ignored", () => {
  const { root } = project({ "config.yaml": "max_runs: 0\nmax_executions: 9\ndefault_provider: c\nprovders: {}\nproviders:\n  c: {type: command, command: [x]}\n  d: {type: nope}\nfamilies: [{contains: gpt, family: openai}, 3]\n" })
  const { config, problems } = loadConfig(root)
  assert.deepEqual(problems.map((p) => p.path), ["provders", "max_runs", "providers.d.type", "families.1"])
  assert.equal(config.max_runs, 4)
  assert.equal(config.max_executions, 9)
  assert.equal(config.default_provider, "c")
  assert.deepEqual(config.providers.c, { type: "command", command: ["x"], prompt: "stdin", result: "text", env: {}, sandbox: true })
  assert.equal(loadConfig(project({ "config.yaml": "a: [" }).root).problems.length, 1)
})

test("an agent needs a provider when the choice is open", () => {
  const files = { "config.yaml": "providers: {x: {type: mock}, y: {type: mock}}" }
  assert.match(errors(parse("version: 1\nnodes: {a: {type: agent, prompt: p}}", files)).join(), /nodes.a.provider: is required/)
  assert.equal((parse("version: 1\nnodes: {a: {type: agent, prompt: p}}", { "config.yaml": "providers: {x: {type: mock}}" }).def!.nodes[0] as { provider: string }).provider, "x")
})

test("cross-flow checks", () => {
  const call = (flow: string, inputs = "{}") => `version: 1\nnodes: {a: {type: flow, flow: ${flow}, inputs: ${inputs}}}`
  const { root, config } = project({
    "flows/child.yaml": "version: 1\ninputs: {x: {type: string, required: true}, y: {type: string}}\nnodes: {a: {type: set, values: {}}}",
    "flows/good.yaml": call("child", "{x: hi}"),
    "flows/bad.yaml": call("child", "{z: 1}"),
    "flows/lost.yaml": call("nowhere"),
    "flows/p.yaml": call("q"),
    "flows/q.yaml": call("r"),
    "flows/r.yaml": call("p"),
    "flows/into.yaml": call("p"),
  })
  const flows = new Map(loadFlows(root, config).map((f) => [f.name, f]))
  assert.ok(flows.get("good")!.def)
  assert.equal(flows.get("good")!.file, ".flows/flows/good.yaml")
  assert.match(errors(flows.get("bad")!).join("\n"), /has no input "z"[\s\S]*requires input "x"/)
  assert.match(errors(flows.get("lost")!).join(), /unknown subflow "nowhere"/)
  for (const name of ["p", "q", "r"]) {
    assert.match(errors(flows.get(name)!).join(), /subflow cycle/, name)
    assert.equal(flows.get(name)!.def, undefined)
  }
  assert.ok(flows.get("into")!.def)
  assert.equal(loadFlow(root, config, "child")!.name, "child")
  assert.equal(loadFlow(root, config, "../x"), undefined)
  assert.deepEqual(loadFlows(project().root, config), [])
})

test("checkInputs coerces, defaults and refuses", () => {
  const def = {
    inputs: {
      s: { type: "string" as const, required: true }, n: { type: "number" as const, default: 2 }, b: { type: "boolean" as const },
      j: { type: "json" as const }, e: { type: "string" as const, enum: ["x", "y"] },
    },
  }
  assert.deepEqual(checkInputs(def, { s: "a", n: "4.5", b: "false", j: '{"k":[1]}', e: "x" }), { inputs: { s: "a", n: 4.5, b: false, j: { k: [1] }, e: "x" }, problems: [] })
  assert.deepEqual(checkInputs(def, { s: "a" }).inputs, { s: "a", n: 2 })
  const bad = checkInputs(def, { n: "", b: "yes", j: "{", e: "z", extra: 1, constructor: 1 })
  assert.deepEqual(bad.problems.map((p) => p.path), ["inputs.extra", "inputs.constructor", "inputs.s", "inputs.n", "inputs.b", "inputs.j", "inputs.e"])
  assert.equal(checkInputs(def, { s: 3 }).problems.length, 1)
})

test("validateOutput", () => {
  const schema: OutputSchema = { type: "object", required: ["v", "constructor"], properties: { v: { type: "string", enum: ["a"] }, l: { type: "array", items: { type: "number" } } } }
  assert.deepEqual(validateOutput(schema, { v: "a", constructor: 1, extra: true }), [])
  assert.deepEqual(validateOutput(schema, { v: "b", l: [1, "2"] }), ["output.constructor: is required", 'output.v: must be one of ["a"]', "output.l[1]: expected number, got string"])
  assert.deepEqual(validateOutput(schema, null), ["output: expected object, got null"])
})
