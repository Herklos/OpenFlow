import assert from "node:assert/strict"
import { test } from "node:test"
import { drive, open, repo, statuses, succeeded } from "./helpers.ts"

test("hello branches on the answer and never calls a model", async () => {
  for (const [answer, said] of [["yes", "Goodbye, Ada"], ["no", "Staying"]] as const) {
    const { engine, fake } = await open(repo())
    const { run, asked } = await drive(engine, "hello", { name: "Ada" }, { ask: [answer] })
    succeeded(run)
    assert.equal(run.outputs!.said, said)
    assert.match(asked[0]!.prompt, /Hello, Ada/)
    assert.equal(statuses(run)[answer === "yes" ? "stay" : "goodbye"], "skipped")
    assert.equal(fake.calls.length, 0)
  }
})

test("triage-files runs one agent per file and adds up the results", async () => {
  const project = repo({ "src/a.txt": "a", "src/b c.txt": "b" })
  const { engine, fake } = await open(project, {
    triage: (request) => ({ priority: request.prompt.includes("src/a.txt") ? "high" : "low", reason: "r" }),
  })
  const { run } = await drive(engine, "triage-files", { folder: "src" })
  succeeded(run)
  assert.equal(fake.calls.length, 2)
  assert.deepEqual(run.outputs!.total, { total: 2, high: ["src/a.txt"], medium: [], low: ["src/b c.txt"] })
})

test("every flow also runs with the built-in mock provider", async () => {
  const { createProviders } = await import("../../../src/flow/providers/index.ts")
  const { Engine } = await import("../../../src/flow/run/index.ts")
  const { loadConfig } = await import("../../../src/flow/def/index.ts")
  const project = repo()
  const config = () => loadConfig(project.root).config
  const engine = new Engine({ root: project.root, config, providers: createProviders(config(), { root: project.root }) })
  await engine.open()
  const { run } = await drive(engine, "spec-change", { request: "x", check: "true" }, { approve: ["approve"] })
  await engine.close()
  succeeded(run)
  assert.deepEqual(run.outputs!.tasks, [])
})
