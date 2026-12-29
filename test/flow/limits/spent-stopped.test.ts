// What a step had used counts also when the program that ran it ends right after: cancelled from elsewhere, or a dry run that is stopped.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { project, stop, until } from "../cli/helpers.ts"
import { paid } from "./stop-helpers.ts"

const FLOW = "version: 1\nnodes:\n  work: { type: agent, provider: mock, prompt: slow }\n"
const CONFIG = "version: 1\nproviders: { mock: { type: mock, script: mock.json, cost_usd: 0.6 } }\nlimits: { day_cost_usd: 5, unpriced: allow }\n"

test("a run cancelled from another terminal, by one that holds it no longer, counts what it used", async (t) => {
  const p = project(t, { x: FLOW, top: "version: 1\nnodes:\n  below: { type: flow, flow: x }\n" }, [{ delay_ms: 60_000 }])
  p.write(".flows/config.yaml", CONFIG)
  for (const [flow, sum] of [["x", "0.60"], ["top", "1.20"]] as const) {
    const held = p.start(["run", flow])
    const runs = () => (JSON.parse(p.cli(["runs", "--json"]).out).runs as { id: string; status: string; parent?: object }[]).filter((r) => r.status === "running" && !r.parent)
    await until(() => /work started/.test(held.output.text))
    await until(() => runs().length === 1)
    // Used is written a moment after the start.
    await new Promise((done) => setTimeout(done, 300))
    const id = runs()[0]!.id
    assert.equal(p.cli(["cancel", id]).code, 0)
    await until(() => held.child.exitCode !== null)
    assert.equal(JSON.parse(p.cli(["status", id, "--json"]).out).usage_total.cost_usd, 0.6)
    assert.match(p.cli(["limits"]).out, new RegExp(`everything +\\$5\\.00 +\\$${sum.replace(".", "\\.")}(?!.*unknown)`))
  }
})

test("a dry run that is stopped says what it cost, and the project counts it", async (t) => {
  const p = project(t, { top: "version: 1\nnodes:\n  below: { type: flow, flow: x }\n", x: FLOW }, [{ delay_ms: 60_000 }])
  p.write(".flows/config.yaml", CONFIG)
  const dry = p.start(["run", "top", "--dry"])
  await until(() => /work started/.test(dry.output.text))
  await new Promise((done) => setTimeout(done, 300))
  assert.equal(await stop(dry.child), 130, dry.output.text)
  assert.match(dry.output.text, /it was interrupted/)
  assert.match(dry.output.text, /models were asked for real: \$0\.60/)
  assert.match(p.cli(["limits"]).out, /everything +\$5\.00 +\$0\.60(?!.*unknown)/)
})

test("an agent that does not stop in time is counted by what it had said, once", async () => {
  const p = paid({ x: "version: 1\nnodes: { a: { type: agent, provider: fake, prompt: go } }\n" })
  p.model.deaf = true
  const e = await p.open({ killGraceMs: -2900 })
  const started = await e.apply({ type: "start", flow: "x", inputs: {} })
  assert.ok(started.ok)
  const call = await p.called(1)
  call.use(0.4)
  await e.apply({ type: "cancel", run: started.run! })
  await e.close()
  call.end()
  await new Promise((done) => setTimeout(done, 50))
  const spent = readFileSync(join(p.root, ".flows", "runs", started.run!, "events.ndjson"), "utf8").split("\n").filter((l) => l.includes("attempt_spent"))
  assert.equal(spent.length, 1)
  assert.equal(JSON.parse(spent[0]!).data.usage.cost_usd, 0.4)
})
