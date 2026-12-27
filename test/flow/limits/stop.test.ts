// A cap that is passed while an agent works stops it, and resume goes on where it was.
import assert from "node:assert/strict"
import { test } from "node:test"
import { send, start, tick, until } from "../run/helpers.ts"
import { FAKE } from "../connect/helpers.ts"
import { tool } from "../gateway/helpers.ts"
import { one, paid } from "./stop-helpers.ts"

const settle = () => new Promise((r) => setTimeout(r, 50))

test("over its budget an attempt is stopped, not counted as a failure, and resume goes on in its session", async () => {
  const p = paid({ f: one() })
  const e = await p.open()
  const id = await start(e, "f")
  const first = await p.called(1)
  first.use(0.6, "shell npm test")
  await settle()
  assert.equal(e.get(id)!.status, "running")
  first.use(1.2)
  await e.idle(id)
  let run = e.get(id)!
  assert.ok(first.signal.aborted)
  assert.equal(run.status, "paused")
  assert.equal(run.pause!.reason, "budget")
  assert.match(run.pause!.message!, /spent \$1\.20, the budget of f is \$1\.00: stopped work, which was at "shell npm test"/)
  const [attempt] = run.nodes.work!.attempts
  assert.deepEqual([attempt!.status, attempt!.error!.code, attempt!.usage!.cost_usd, attempt!.session], ["failed", "over_budget", 1.2, "s1"])
  assert.equal(run.usage.cost_usd, 1.2)
  assert.equal(p.events(id).filter((x) => x.type === "attempt_spent").length, 0)

  await send(e, { type: "resume", run: id })
  const second = await p.called(2)
  assert.equal(second.session, "s1")
  assert.match(second.prompt, /stopped part way because the budget ran out.*\n.*check before you do it again/s)
  assert.doesNotMatch(second.prompt, /^do it/)
  // Stopped again at once: the same, and nothing counts as a failure.
  second.use(1.5)
  await e.idle(id)
  assert.equal(e.get(id)!.status, "paused")
  assert.match(e.get(id)!.pause!.message!, /it was stopped here once before: a higher cap/)
  await send(e, { type: "resume", run: id })
  const third = await p.called(3)
  assert.equal(third.session, "s1")
  third.use(0.9)
  third.end()
  await e.idle(id)
  run = e.get(id)!
  assert.equal(run.status, "succeeded")
  assert.equal(run.usage.cost_usd!.toFixed(1), "3.6")
})

test("on_over: finish lets the call end, in the config and in the flow, and the flow's word wins", async () => {
  for (const [budget, config, stops] of [
    ["budget: { cost_usd: 1 }", "limits: { on_over: finish }\n", false],
    ["budget: { cost_usd: 1, on_over: finish }", "", false],
    ["budget: { cost_usd: 1, on_over: stop }", "limits: { on_over: finish }\n", true],
  ] as const) {
    const p = paid({ f: one("", budget) }, config)
    const e = await p.open()
    const id = await start(e, "f")
    const call = await p.called(1)
    call.use(5)
    await settle()
    assert.equal(call.signal.aborted, stops, budget + config)
    if (!stops) call.end()
    await e.idle(id)
    assert.equal(e.get(id)!.status, stops ? "paused" : "succeeded")
  }
})

test("max_cost_usd stops one attempt, and the next has as much again", async () => {
  const p = paid({ f: one("max_cost_usd: 0.5", "") })
  const e = await p.open()
  const id = await start(e, "f")
  ;(await p.called(1)).use(0.7)
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /spent \$0\.70, max_cost_usd of f\.work is \$0\.50/)
  await send(e, { type: "resume", run: id })
  const second = await p.called(2)
  second.use(0.4)
  second.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})

test("a provider that tells its usage at the end is not stopped; what comes next waits", async () => {
  const p = paid({ f: `version: 1\nbudget: { cost_usd: 1 }\nnodes:\n  a: { type: agent, provider: fake, prompt: a }\n  b: { type: agent, provider: fake, prompt: b }\nedges: [a -> b]\n` })
  const e = await p.open()
  const id = await start(e, "f")
  const call = await p.called(1)
  call.use(0.1)
  call.end()
  const second = await p.called(2)
  second.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})

const fan = `version: 1
budget: { cost_usd: 1 }
nodes:
  list: { type: set, values: { items: [x, y] } }
  each: { type: agent, provider: fake, prompt: "do {{ item }}", for_each: { items: nodes.list.output.items } }
edges: [list -> each]
`

test("two attempts pass the cap together: only the latest started is stopped, the other until it uses more", async () => {
  const p = paid({ f: fan })
  const e = await p.open()
  const id = await start(e, "f")
  await p.called(2)
  const [early, late] = p.model.calls
  early!.use(0.6)
  late!.use(0.6)
  await until(() => late!.signal.aborted)
  await settle()
  assert.ok(!early!.signal.aborted)
  assert.match(e.get(id)!.pause!.message!, /spent \$1\.20.*stopped each\[1\]/)
  early!.end()
  await e.idle(id)
  await send(e, { type: "resume", run: id })
  const again = await p.called(3)
  assert.equal(again.session, "s2")
  again.end()
  await e.idle(id)
  const run = e.get(id)!
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.each!.items, { total: 2, done: 2, failed: 0 })

  // The one that goes on spending is stopped as well.
  const more = paid({ f: fan })
  const two = await more.open()
  const other = await start(two, "f")
  await more.called(2)
  more.model.calls[0]!.use(0.6)
  more.model.calls[1]!.use(0.6)
  await until(() => more.model.calls[1]!.signal.aborted)
  more.model.calls[0]!.use(0.7)
  await two.idle(other)
  assert.ok(more.model.calls.every((c) => c.signal.aborted))
})

test("a daily cap stops the call at work, pauses for the day, and resume grants it again", async () => {
  const p = paid({ f: one("", "") }, "limits: { day_cost_usd: 1, unpriced: allow }\n")
  const e = await p.open()
  const id = await start(e, "f")
  ;(await p.called(1)).use(1.4)
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /spent \$1\.40 today, the daily limit is \$1\.00: stopped work.*or wait for midnight$/)
  await send(e, { type: "resume", run: id })
  const second = await p.called(2)
  second.use(0.9)
  await settle()
  assert.ok(!second.signal.aborted)
  second.use(1.1)
  await e.idle(id)
  assert.equal(e.get(id)!.status, "paused")
  // After midnight it goes on by itself.
  await p.clock.advance(25 * 3600_000)
  const third = await p.called(3)
  assert.equal(third.session, "s1")
  third.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})

test("a resume before the stopped call has ended counts from all that was used", async () => {
  const p = paid({ f: one() })
  p.model.deaf = true
  const e = await p.open()
  const id = await start(e, "f")
  const first = await p.called(1)
  first.use(1.3)
  await until(() => first.signal.aborted)
  await send(e, { type: "resume", run: id })
  await settle()
  assert.equal(p.model.calls.length, 1)
  first.end()
  const second = await p.called(2)
  second.use(0.5)
  await settle()
  assert.ok(!second.signal.aborted)
  second.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})

test("a host that died before it could stop the attempt does it when it starts again", async () => {
  const p = paid({ f: one() }, "limits: { on_over: finish }\n")
  const first = await p.open()
  const id = await start(first, "f")
  ;(await p.called(1)).use(1.2, "edit main.ts")
  await settle()
  await first.close()
  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock } }\n")
  const e = await p.open()
  await tick()
  const run = e.get(id)!
  assert.equal(run.status, "paused")
  assert.match(run.pause!.message!, /stopped work, which was at "edit main.ts"/)
  assert.deepEqual([run.nodes.work!.attempts[0]!.error!.code, run.usage.cost_usd], ["over_budget", 1.2])
  assert.equal(p.events(id).filter((x) => x.type === "node_interrupted").length, 0)
  await send(e, { type: "resume", run: id })
  assert.equal((await p.called(2)).session, "s1")
})

test("a host that died between the pause and the stopped attempt's end journals it once", async () => {
  const p = paid({ f: one("max_cost_usd: 1", "") })
  const first = await p.open()
  const id = await start(first, "f")
  ;(await p.called(1)).use(1.2)
  await first.idle(id)
  await first.close()
  assert.equal(p.events(id).at(-1)!.type, "attempt_finished")
  p.cut(id, 1)
  const e = await p.open()
  await tick()
  assert.equal(e.get(id)!.status, "paused")
  assert.equal(e.get(id)!.nodes.work!.attempts[0]!.error!.code, "over_budget")
  assert.deepEqual(p.events(id).map((x) => x.type).filter((t) => t === "run_paused" || t === "attempt_finished"), ["run_paused", "attempt_finished"])
  assert.equal(p.model.calls.length, 1)
})

test("a child run is stopped under its parent's budget, and the whole tree goes on after resume", async () => {
  const p = paid({ parent: `version: 1\nbudget: { cost_usd: 1 }\nnodes:\n  call: { type: flow, flow: child }\n`, child: one("", "") })
  const e = await p.open()
  const id = await start(e, "parent")
  ;(await p.called(1)).use(2)
  await e.idle(id)
  const child = e.get(id)!.nodes.call!.children[0]!
  assert.equal(e.get(id)!.status, "paused")
  assert.equal(e.get(child)!.status, "paused")
  assert.match(e.get(id)!.pause!.message!, /the budget of parent is \$1\.00: stopped child\.work/)
  await send(e, { type: "resume", run: id })
  const second = await p.called(2)
  second.use(0.5)
  second.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})

test("a chat turn that is stopped goes on in the conversation, with nothing asked", async () => {
  const p = paid({ f: `version: 1\nbudget: { cost_usd: 1 }\nnodes:\n  talk: { type: chat, provider: fake, prompt: help, options: [{ id: ok, label: Done }] }\n` })
  const e = await p.open()
  const id = await start(e, "f")
  ;(await p.called(1)).use(1.5)
  await e.idle(id)
  assert.equal(e.needs().length, 0)
  assert.equal(e.get(id)!.nodes.talk!.chat![0]!.error, undefined)
  await send(e, { type: "resume", run: id })
  const second = await p.called(2)
  assert.equal(second.session, "s1")
  assert.match(second.prompt, /stopped part way/)
  second.end("here you are")
  await e.idle(id)
  assert.equal(e.get(id)!.nodes.talk!.chat![0]!.messages.at(-1)!.text, "here you are")
  assert.equal(e.needs().length, 1)
})

test("proposals: each is an attempt, and a stopped one is made again", async () => {
  const p = paid({ f: one("proposals: { count: 2, pick: person }") })
  const e = await p.open()
  const id = await start(e, "f")
  await p.called(2)
  p.model.calls[0]!.use(0.3)
  p.model.calls[1]!.use(1.0)
  await until(() => p.model.calls[1]!.signal.aborted)
  p.model.calls[0]!.end("first")
  await e.idle(id)
  await send(e, { type: "resume", run: id })
  const third = await p.called(3)
  third.end("second")
  await e.idle(id)
  assert.equal(e.needs()[0]!.request.picking, true)
})

test("an attempt that sent a write is stopped the same way, and resume asks before making it again", { timeout: 30_000 }, async () => {
  process.env.GATEWAY_TEST_TOKEN = "not-a-real-token"
  const config = `secrets: { tok: { env: GATEWAY_TEST_TOKEN } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new], env: { TOKEN: "\${{ secret.tok }}" } }
`
  const p = paid({ f: one("connections: [{ name: notes, tools: [add_*], write: allow }]") }, config)
  const e = await p.open()
  const id = await start(e, "f")
  const call = await p.called(1)
  await tool(call.gateway!, "notes_add_note", { text: "hi" })
  call.use(2)
  await e.idle(id)
  assert.match(e.get(id)!.pause!.message!, /work had sent a write, so resume asks before it is made again/)
  assert.equal(e.needs().length, 0)
  await send(e, { type: "resume", run: id })
  await e.idle(id)
  assert.equal(p.model.calls.length, 1)
  const [need] = e.needs()
  assert.match(need!.request.prompt, /stopped by a cap after it had sent a write/)
  await send(e, { type: "decide", run: id, node: "work", choice: "rerun" })
  const second = await p.called(2)
  assert.equal(second.session, "s1")
  second.end()
  await e.idle(id)
  assert.equal(e.get(id)!.status, "succeeded")
})
