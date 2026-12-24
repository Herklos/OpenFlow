// Rules that answer: once, within their limit, and never past a write or a question that is not theirs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { readEvents, readNeeds } from "../../../src/flow/run/index.ts"
import { ruleProblems } from "../../../src/flow/rules/check.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { answeredByRules } from "../../../src/flow/rules/log.ts"
import { sendGesture, gestureResult } from "../../../src/flow/host/index.ts"
import { project, run, settle, until } from "../host/helpers.ts"

const PAY = `version: 1
inputs:
  amount: { type: number, required: true }
nodes:
  approve: { type: human, prompt: "Pay {{ inputs.amount }}?" }
  done: { type: set, values: { by: "{{ nodes.approve.output.by }}" } }
edges:
  - approve -> done
outputs:
  by: nodes.done.output.by
`
const RULES = `- { flow: pay, node: approve, when: "inputs.amount < 50", choose: approve, max_per_day: 2 }\n`

const flowsOf = (root: string) => loadFlows(root, loadConfig(root).config)
const decided = (root: string, id: string) => readEvents(root, id).filter((e) => e.type === "node_decided")

test("a rule answers once, by name, and its daily limit holds across restarts", async (t) => {
  const p = project(t, { pay: PAY })
  p.write(".flows/rules.yaml", RULES)
  const host = await p.host()
  const first = await run(host, "pay", { amount: "10" })
  assert.equal(first.status, "succeeded")
  assert.equal((first.outputs as { by: string }).by, "rule")
  const events = decided(p.root, first.id)
  assert.equal(events.length, 1)
  assert.equal(events[0]!.data.rule, "pay/approve")
  assert.equal((await run(host, "pay", { amount: "900" })).status, "waiting")
  await host.close()

  const again = await p.host()
  assert.equal((await run(again, "pay", { amount: "20" })).status, "succeeded")
  assert.equal((await run(again, "pay", { amount: "30" })).status, "waiting", "the third answer of the day")
  assert.deepEqual(answeredByRules(p.root).map((a) => a.rule), ["pay/approve", "pay/approve"])
  assert.equal(readNeeds(p.root).length, 2)
})

test("a rule whose expression fails answers nothing and the log says so", async (t) => {
  const p = project(t, { pay: PAY })
  p.write(".flows/rules.yaml", `- { flow: pay, node: approve, when: "sum(inputs.amount) > 0", choose: approve }\n`)
  const host = await p.host()
  assert.equal((await run(host, "pay", { amount: "1" })).status, "waiting")
  assert.ok(p.logs.some((l) => l.includes("`when` failed")), p.logs.join("\n"))
})

test("an interrupted node is not a rule's to answer, and the inbox cannot claim a rule", async (t) => {
  const p = project(t, { work: `version: 1\nnodes:\n  work: { type: script, run: "sleep 30", sandbox: false }\n`, pay: PAY })
  p.write(".flows/rules.yaml", `- { flow: work, node: work, choose: rerun }\n- { flow: work, node: work, choose: skip }\n`)
  const host = await p.host()
  const started = await host.engine.apply({ type: "start", flow: "work", inputs: {} })
  assert.ok(started.ok)
  await until(() => host.engine.get(started.run!)?.nodes.work?.status === "running")
  await host.close()
  const again = await p.host()
  await settle()
  assert.equal(again.engine.get(started.run!)!.nodes.work!.request?.kind, "interrupted")
  assert.equal(decided(p.root, started.run!).length, 0)

  const asked = await run(again, "pay", { amount: "1" })
  const sent = sendGesture(p.root, { type: "decide", run: asked.id, node: "approve", choice: "approve", by: "rule", rule: "x" } as never)
  assert.equal((await gestureResult(p.root, sent.id, 5000))?.ok, false)
})

const SEND = `version: 1
nodes:
  approve: { type: human, prompt: "Send?" }
  send: { type: http, url: "http://127.0.0.1:9/x", method: POST }
edges:
  - { from: approve, to: send, when: "output.choice == 'approve'" }
`
const CALLER = `version: 1
nodes:
  ask: { type: flow, flow: inner }
  send: { type: http, url: "http://127.0.0.1:9/x", method: POST }
edges:
  - ask -> send
`
const INNER = `version: 1\nnodes:\n  ok: { type: human, prompt: "Ok?" }\n`

test("a rule that leads to a write needs allow_writes, also through the flow that calls", async (t) => {
  const p = project(t, { send: SEND, outer: CALLER, inner: INNER })
  p.write(".flows/rules.yaml", `- { flow: send, node: approve, choose: approve }\n- { flow: send, node: approve, choose: reject }\n- { flow: inner, node: ok, choose: approve }\n- { flow: send, node: nope, choose: approve }\n- { flow: send, node: approve, choose: maybe, when: "nodes.zz.output" }\n`)
  const found = ruleProblems(p.root, flowsOf(p.root)).map((x) => `${x.severity} ${x.path}: ${x.message}`)
  assert.ok(found.some((l) => /warning 0\.choose.*will not answer.*"send", which writes \(POST\)/.test(l)), found.join("\n"))
  assert.ok(!found.some((l) => l.startsWith("warning 1.")), "reject leads nowhere")
  assert.ok(found.some((l) => /warning 2\.choose.*"send", which writes/.test(l)), found.join("\n"))
  assert.ok(found.some((l) => l.startsWith("error 3.node")))
  assert.ok(found.some((l) => /error 4\./.test(l)))

  writeFileSync(join(p.root, ".flows", "rules.yaml"), `- { flow: inner, node: ok, choose: approve }\n- { flow: send, node: approve, choose: approve }\n`)
  const host = await p.host()
  const outer = await run(host, "outer")
  assert.equal(outer.status, "waiting")
  assert.equal((await run(host, "send")).status, "waiting")
  writeFileSync(join(p.root, ".flows", "rules.yaml"), `- { flow: send, node: approve, choose: approve, allow_writes: true }\n`)
  await until(() => p.runs("send")[0]!.nodes.approve!.status === "succeeded")
})
