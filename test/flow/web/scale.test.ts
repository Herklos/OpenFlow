import assert from "node:assert/strict"
import { test } from "node:test"
import { loadFlow, loadConfig } from "../../../src/flow/def/index.ts"
import { Journal, journalPath } from "../../../src/flow/run/journal.ts"
import { call, FLOW, project, serve } from "./helpers.ts"

test("summaries of 500 runs stay fast and follow changes", async () => {
  const p = project({ review: FLOW })
  const def = loadFlow(p.root, loadConfig(p.root).config, "review")!.def!
  const ts = (i: number) => new Date(Date.parse("2026-01-01T00:00:00Z") + i * 1000).toISOString()
  for (let i = 0; i < 500; i++) {
    const id = `r-gen-${String(i).padStart(4, "0")}`
    const journal = Journal.open(journalPath(p.root, id))
    journal.append("run_created", { id, flow: "review", def, inputs: { topic: "x" }, trigger: "manual" }, ts(i))
    journal.append("run_started", {}, ts(i))
    if (i) journal.append("run_finished", { status: "succeeded", outputs: {} }, ts(i))
    journal.close()
  }
  const web = await serve(p.root)
  await call(web, "/api/flow/runs")
  const began = performance.now()
  for (let i = 0; i < 5; i++) {
    assert.equal((await call(web, "/api/flow/runs?limit=1000")).json.runs.length, 500)
    assert.equal((await call(web, "/api/flow/flows")).json.flows[0].runs.total, 500)
    assert.equal((await call(web, "/api/flow/needs")).json.needs.length, 0)
  }
  const each = (performance.now() - began) / 15
  assert.ok(each < 250, `${each.toFixed(0)} ms per request`)

  const journal = Journal.open(journalPath(p.root, "r-gen-0000"))
  journal.append("run_finished", { status: "failed", error: { code: "x", message: "y" } }, ts(900))
  journal.close()
  const failed = (await call(web, "/api/flow/runs?status=failed")).json.runs
  assert.deepEqual(failed.map((r: any) => r.id), ["r-gen-0000"])
})
