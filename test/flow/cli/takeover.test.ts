// `openflow run` handed to another command's host: when that host stops, the run is not left behind.
import assert from "node:assert/strict"
import { test } from "node:test"
import { project, SLOW, until } from "./helpers.ts"

const QUICK = `version: 1
nodes:
  work: { type: set, values: { said: done } }
outputs: { said: nodes.work.output.said }
`

test("a run queued behind another command's host goes on here when that host is killed", async (t) => {
  const p = project(t, { slow: SLOW.replace("prompt: slow", "prompt: slow, on_interrupt: fail"), quick: QUICK }, [{ match: "slow", delay_ms: 60_000 }])
  p.write(".flows/config.yaml", "version: 1\nmax_runs: 1\nproviders: { mock: { type: mock, script: mock.json } }\n")
  const first = p.start(["run", "slow"])
  await until(() => /work started/.test(first.output.text))
  const second = p.start(["run", "quick"])
  await until(() => /queued: 1 of 1 runs are active/.test(second.output.text))
  first.child.kill("SIGKILL")
  const code = await new Promise((done) => second.child.once("close", done))
  assert.match(second.output.text, /the host stopped: this command carries the run on/)
  assert.match(second.output.text, /"said": "done"/)
  assert.equal(second.output.text.match(/work started/g)?.length, 1, second.output.text)
  assert.equal(code, 0, second.output.text)
})
