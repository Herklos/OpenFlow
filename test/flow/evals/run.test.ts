import assert from "node:assert/strict"
import { createServer, type ServerResponse } from "node:http"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { planEval } from "../../../src/flow/evals/plan.ts"
import { compareResults } from "../../../src/flow/evals/compare.ts"
import { listResults, summarize } from "../../../src/flow/evals/results.ts"
import { runEval } from "../../../src/flow/evals/run.ts"
import { Ledger } from "../../../src/flow/limits/ledger.ts"
import { ProviderError, type AgentRequest } from "../../../src/flow/types.ts"
import { catalog, CONFIG, EVAL, FLOW, project, scripted } from "./helpers.ts"

test("the plan counts calls, prices them from the catalog and says what has no price", (t) => {
  const p = project(t)
  const unknown = planEval(p.root, "triage")
  assert.equal(unknown.total.calls, 4)
  p.write(".flows/state/catalog.json", catalog({ input: 1, output: 2 }))
  const priced = planEval(p.root, "triage", { repeat: 3 })
  assert.equal(priced.total.calls, 12)
  assert.equal(priced.total.unpriced_calls, 0)
  assert.ok(priced.total.cost_usd > 0)
  p.write(".flows/state/catalog.json", catalog())
  p.write(".flows/config.yaml", CONFIG.replace("type: mock", "type: command, command: [x]"))
  const free = planEval(p.root, "triage")
  assert.equal(free.total.unpriced_calls, 4, "unpriced is never free")
  assert.equal(free.total.cost_usd, 0)
})

test("results by model, with repeats, a failed check apart from a case that did not run", async (t) => {
  const p = project(t)
  const seen: AgentRequest[] = []
  const down = (r: AgentRequest) => (r.model === "acme/large" && r.prompt.includes("crashes") ? new ProviderError("provider_error", "503", "provider") : undefined)
  const { result, path } = await runEval(planEval(p.root, "triage", { repeat: 2 }), { providers: scripted(seen, 0.01, down) })
  assert.equal(seen.filter((r) => r.model === "acme/small").length, 4)
  const { cells, cases } = summarize(result)
  assert.deepEqual(cells.map((c) => [c.model, c.passed, c.failed, c.errors]), [["acme/small", 2, 2, 0], ["acme/large", 2, 0, 2]])
  assert.deepEqual(cases.map((c) => [c.case, c.cells.map((x) => `${x.passed} of ${x.ran}`)]), [["crash", ["0 of 2", "0 of 0"]]])
  assert.ok(existsSync(path))
  // Nothing of the throwaway runs is left in the project.
  assert.equal(existsSync(join(p.root, ".flows/runs")), false)
  assert.match(readFileSync(join(p.root, ".flows/flows/triage.yaml"), "utf8"), /model: writer/)
})

test("--max-cost stops between calls and the daily caps count what an evaluation spent", async (t) => {
  const p = project(t)
  const seen: AgentRequest[] = []
  const { result } = await runEval(planEval(p.root, "triage"), { providers: scripted(seen, 1), maxCost: 2 })
  assert.equal(seen.length, 2)
  assert.equal(result.attempts.length, 2)
  assert.match(result.stopped!, /--max-cost \$2.*2 of 4 case runs were done/)
  assert.deepEqual(new Ledger(p.root).entries().map((e) => [e.flows[0], e.cost]), [["triage", 1], ["triage", 1]])
  p.write(".flows/config.yaml", `${CONFIG}limits: { day_cost_usd: 2 }\n`)
  const capped = await runEval(planEval(p.root, "triage"), { providers: scripted(seen, 1), allowUnpriced: true })
  assert.equal(seen.length, 2, "no further call under the cap")
  assert.match(capped.result.stopped!, /daily cap|spent \$2.00 today/)
})

test("a judge sees no model and no prompt name, and one of the same family is said", async (t) => {
  const p = project(t, { ".flows/evals/triage.yaml": EVAL.replace(`checks: ["output.category == 'bill'"]`, "checks: [{ judge: reviewer, ask: Is it right? }]").replace("[writer, big]", "[writer, openai/gpt-mini]") })
  const seen: AgentRequest[] = []
  const plan = planEval(p.root, "triage", { prompts: ["sort.md", "short.md"] })
  assert.ok(plan.notes.some((n) => /openai\/gpt-x and openai\/gpt-mini are both openai/.test(n)), plan.notes.join("; "))
  const { result } = await runEval(plan, { providers: scripted(seen, 0) })
  const judged = seen.filter((r) => r.node === "eval-judge")
  assert.equal(judged.length, 4)
  for (const r of judged) assert.doesNotMatch(r.prompt, /acme|gpt-mini|short\.md|sort\.md/)
  assert.ok(seen.some((r) => r.prompt.startsWith("I was charged twice?")), "the other prompt was asked")
  assert.equal(summarize(result).cells.length, 4)
})

test("a comparison says what cannot be compared", async (t) => {
  const p = project(t)
  const once = async () => (await runEval(planEval(p.root, "triage"), { providers: scripted([], 0) })).result
  const before = await once()
  p.write(".flows/prompts/sort.md", "Sort it: {{ inputs.message }}")
  p.write(".flows/evals/triage.yaml", EVAL.replace("It crashes", "It always crashes"))
  const after = await once()
  const found = compareResults(before, after)
  assert.ok(found.notes.some((n) => /prompt "current" changed/.test(n)))
  assert.deepEqual(found.rows.filter((r) => !r.comparable).map((r) => [r.case, r.why]), [["crash", "the case changed"], ["crash", "the case changed"]])
  assert.equal(listResults(p.root, "triage").length, 2)
})

test("works with opencode: asks in a throwaway folder and takes its cost", async (t) => {
  const folders: string[] = []
  let stream: ServerResponse | undefined
  const server = createServer(async (req, res) => {
    let raw = ""
    for await (const c of req) raw += c
    const send = (data: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(data)) }
    if (req.url === "/api/event") { stream = res; res.writeHead(200, { "content-type": "text/event-stream" }); res.write(": hi\n\n") }
    else if (req.url === "/api/session") { folders.push(JSON.parse(raw).location.directory); send({ data: { id: "ses_1" } }) }
    else if (req.url!.endsWith("/prompt")) { stream!.write(`data: ${JSON.stringify({ type: "session.execution.succeeded", data: { sessionID: "ses_1" } })}\n\n`); send({ data: { id: "msg_1" } }) }
    else if (req.url!.endsWith("/wait")) { res.writeHead(204); res.end() }
    else if (req.url!.endsWith("/context")) {
      const reply = { type: "assistant", model: { providerID: "acme", id: "small" }, cost: 0.5, tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } }, content: [{ type: "text", text: '{"category":"bill"}' }] }
      send({ data: [{ id: "msg_1", type: "user" }, reply, { type: "idle", outcome: "succeeded" }] })
    } else send({})
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const p = project(t, { ".flows/config.yaml": CONFIG.replace("type: mock", `type: opencode, url: "${url}"`) })
  const { result } = await runEval(planEval(p.root, "triage", { models: ["writer"] }))
  assert.equal(result.cost_usd, 1)
  assert.deepEqual(summarize(result).cells.map((c) => [c.passed, c.failed, c.errors]), [[1, 1, 0]])
  assert.ok(folders.every((f) => f !== p.root))
})

test("a flow that lists its nodes, with proposals: each case asks the model of the cell once", async (t) => {
  const listed = FLOW.replace("  sort:\n", "  - id: sort\n").replace("  fix:\n", "  - id: fix\n").replace("    prompt_file: sort.md\n", "    prompt_file: sort.md\n    proposals: { models: [writer, reviewer], pick: person }\n")
  const p = project(t, { ".flows/flows/triage.yaml": listed })
  const seen: AgentRequest[] = []
  const { result } = await runEval(planEval(p.root, "triage"), { providers: scripted(seen, 0.01) })
  assert.deepEqual(seen.map((r) => r.model).sort(), ["acme/large", "acme/large", "acme/small", "acme/small"])
  assert.ok(result.attempts.every((a) => a.calls === 1 && !Array.isArray(a.output)))
})

test("proposals are left out and said, a role can judge, and a failed check shows what it saw", async (t) => {
  const flow = FLOW.replace("    model: writer\n", "    model: writer\n    proposals: { count: 3, pick: person }\n")
  const evals = EVAL.replace("models: [writer, big]", "models: [writer]").replace(`checks: ["output.category == 'bill'"]`, "checks: [{ judge: editor, ask: Is it right? }]")
  const p = project(t, { ".flows/flows/triage.yaml": flow, ".flows/evals/triage.yaml": evals, ".flows/roles/editor.md": "---\nmodel: reviewer\n---\nYou are a strict editor." })
  const plan = planEval(p.root, "triage")
  assert.equal(plan.total.calls, 3)
  assert.match(plan.notes.join("\n"), /proposals of sort are left out/)
  const seen: AgentRequest[] = []
  const { result } = await runEval(plan, { providers: scripted(seen) })
  assert.equal(seen.length, 3)
  const judged = seen.find((r) => r.node === "eval-judge")!
  assert.equal(judged.model, "openai/gpt-x")
  assert.match(judged.prompt, /^You are a strict editor\./)
  assert.deepEqual(result.attempts.map((a) => a.status), ["passed", "failed"])
  assert.equal(result.attempts[1]!.checks[0]!.why, 'saw output.category is "bill"')
})

test("a mock with a cost is paid: the plan prices it and --max-cost stops it", async (t) => {
  const p = project(t, { ".flows/config.yaml": CONFIG.replace("{ type: mock }", "{ type: mock, cost_usd: 0.5 }") })
  const plan = planEval(p.root, "triage")
  assert.equal(plan.total.cost_usd, 2)
  const { result } = await runEval(plan, { maxCost: 1 })
  assert.equal(result.cost_usd, 1)
  assert.match(result.stopped!, /--max-cost/)
})
