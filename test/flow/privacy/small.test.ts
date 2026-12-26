import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { listRecords } from "../../../src/flow/records/store.ts"
import { saveRules, rulesBase } from "../../../src/flow/rules/save.ts"
import { agent, finished, project, send, start, statuses } from "../run/helpers.ts"

const NOTE = `version: 1
name: note
prefix: NOTE
statuses: [ { id: open } ]
fields:
  about: { type: string }
`

test("a subflow run again updates the record it made", async () => {
  const p = project({
    child: "version: 1\nnodes:\n  save: { type: record, action: create, kind: note, fields: { title: \"{{ run.id }}\" } }\n",
    parent: "version: 1\nnodes:\n  call: { type: flow, flow: child }\n  work: { type: agent, provider: fake, prompt: x }\nedges:\n  - call -> work\n",
  })
  p.write(".flows/kinds/note.yaml", NOTE)
  p.fake.script = () => new Error("no")
  const engine = await p.engine()
  const id = await start(engine, "parent")
  assert.equal((await finished(engine, id)).status, "failed")
  p.fake.script = () => "ok"
  await send(engine, { type: "retry", run: id, node: "call" })
  assert.equal((await finished(engine, id)).status, "succeeded")
  const { records } = listRecords(p.root, "note")
  assert.equal(records.length, 1)
  // Made by the first child, rewritten with what the second one gave.
  assert.notEqual(records[0]!.title, records[0]!.source!.run)
})

test("one answer for every item of a node that asks the same", async () => {
  const p = project({ many: "version: 1\nnodes:\n  ask: { type: human, prompt: \"{{ item }}?\", for_each: { items: \"[1, 2, 3]\" } }\n" })
  const engine = await p.engine()
  const id = await start(engine, "many")
  await engine.idle(id)
  const old = await engine.apply({ type: "decide", run: id, node: "ask", index: 0, choice: "approve", since: "2020-01-01T00:00:00.000Z" })
  assert.equal(old.ok ? "" : old.reason, "stale")
  const result = await engine.apply({ type: "decide", run: id, node: "ask", choice: "approve", all: true })
  assert.deepEqual(result, { ok: true, run: id, data: { answered: 3 } })
  assert.deepEqual(statuses(await finished(engine, id)), { ask: "succeeded" })
})

test("eval_add writes a case and says what it holds", async () => {
  const p = project({ one: `version: 1\ninputs:\n  who: { type: string, required: true, personal: true }\nnodes:\n  work: ${agent()}\n` })
  const engine = await p.engine()
  const id = await start(engine, "one", { who: "Ann Smithson" })
  await finished(engine, id)
  const result = await engine.apply({ type: "eval_add", run: id, node: "work" })
  assert.ok(result.ok, JSON.stringify(result))
  assert.deepEqual((result.data as { inputs: string[]; left_out: string[] }).left_out, ["who"])
  assert.ok(!readFileSync(join(p.root, ".flows/evals/one-work.yaml"), "utf8").includes("Smithson"))
})

test("rules saved from the page keep comments and refuse what writes", () => {
  const p = project({
    pay: `version: 1\nnodes:\n  ask: { type: human, prompt: ok }\n  send: { type: script, run: git push }\nedges:\n  - { from: ask, to: send, when: "output.choice == 'approve'" }\n`,
  })
  p.write(".flows/rules.yaml", "# money\n- { flow: pay, node: ask, choose: reject } # small ones\n")
  const rule = { at: 0, flow: "pay", node: "ask", choose: "reject", when: "true" }
  const save = (rules: object[], base = rulesBase(p.root)) => saveRules(p.root, { base, rules })
  assert.throws(() => save([rule], "old"), { code: "rules_changed" })
  assert.throws(() => save([{ ...rule, choose: "approve" }]), { code: "needs_allow_writes" })
  assert.throws(() => save([{ ...rule, allow_writes: true }]), { code: "needs_allow_writes" })
  assert.throws(() => save([{ ...rule, node: "nobody" }]), { code: "invalid_rules" })
  save([rule, { flow: "pay", node: "ask", choose: "reject", max_per_day: 2 }])
  const text = readFileSync(join(p.root, ".flows/rules.yaml"), "utf8")
  assert.match(text, /^# money\n/)
  assert.match(text, /when: .*true.*# small ones/)
  assert.match(text, /max_per_day: 2/)
  save([])
  assert.equal(readdirSync(join(p.root, ".flows")).includes("rules.yaml"), true)
})
