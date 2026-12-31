// `approvals: { of: 2, alone: true }`: two people where the config names people, the one owner where it names none.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { questions } from "../../../src/flow/phone/questions.ts"
import type { Engine } from "../../../src/flow/run/index.ts"
import { readNeeds } from "../../../src/flow/run/index.ts"
import type { Gesture } from "../../../src/flow/types.ts"
import { finished, project, start } from "../run/helpers.ts"

const PEOPLE = `people:
  ana: { groups: [finance] }
  ben: { groups: [sales] }
`
const flow = (approvals: string, extra = "") => `version: 1
nodes:
  approve: { type: human, prompt: Pay?, options: [{ id: pay, approvals: ${approvals} }, reject]${extra} }
`
const ALONE = "{ of: 2, alone: true }"

const ask = (e: Engine, run: string, by: string | undefined, choice = "pay") =>
  e.apply({ type: "decide", run, node: "approve", choice, ...(by ? { by } : {}) } as Gesture)
const error = (result: Awaited<ReturnType<typeof ask>>) => (result.ok ? "ok" : result.error)
const problems = (root: string, name = "pay") => loadFlows(root, loadConfig(root).config).find((f) => f.name === name)!.problems.map((p) => `${p.severity} ${p.path}`)

test("without people the one owner is enough, and the question carries no approvals", async () => {
  const p = project({ pay: flow(ALONE) })
  assert.deepEqual(problems(p.root), [])
  const e = await p.engine()
  const run = await start(e, "pay")
  const { request } = readNeeds(p.root)[0]!
  assert.deepEqual(request.options[0], { id: "pay", label: "pay" })
  assert.equal(questions(p.root, undefined, readNeeds(p.root))[0]!.desk, undefined)
  // A rule, a gateway and the owner agent are not the owner.
  for (const by of ["rule", "gateway", "owner_agent"]) assert.equal(error(await ask(e, run, by)), "sign_in")
  assert.equal(error(await ask(e, run, undefined)), "ok")
  assert.equal((await finished(e, run)).status, "succeeded")
})

test("with people it is exactly approvals: 2", async () => {
  const p = project({ pay: flow(ALONE), plain: flow("2"), one: flow(ALONE, ", assignee: ana"), same: flow("2", ", assignee: ana") }, PEOPLE)
  assert.deepEqual(problems(p.root), [])
  assert.deepEqual(problems(p.root, "one"), ["warning nodes.approve.options.0.approvals"])
  assert.deepEqual(problems(p.root, "one"), problems(p.root, "same"))
  const e = await p.engine()
  const run = await start(e, "pay")
  assert.deepEqual(readNeeds(p.root)[0]!.request.options[0], { id: "pay", label: "pay", approvals: 2 })
  assert.equal(error(await ask(e, run, "rule")), "sign_in")
  const first = await ask(e, run, "ana")
  assert.deepEqual(first.ok && first.data, { approved: 1, of: 2 })
  assert.equal(error(await ask(e, run, "ben")), "ok")
})

test("the owner and 'you' are the owner, and the owner agent may still choose what needs no approvals", async () => {
  const p = project({ pay: flow(ALONE) })
  const e = await p.engine()
  for (const [by, choice] of [["owner", "pay"], ["you", "pay"], ["owner_agent", "reject"]] as const) {
    const run = await start(e, "pay")
    assert.equal(error(await ask(e, run, by, choice)), "ok")
    await finished(e, run)
  }
})

test("a question open when people are added keeps what it was asked with, and still takes no rule", async () => {
  const p = project({ pay: flow(ALONE) })
  const e = await p.engine()
  const run = await start(e, "pay")
  appendFileSync(join(p.root, ".flows/config.yaml"), PEOPLE)
  assert.equal(error(await ask(e, run, "rule")), "sign_in")
  assert.equal(error(await ask(e, run, "owner_agent")), "sign_in")
  assert.equal(error(await ask(e, run, "ana")), "ok")
  assert.equal((await finished(e, run)).status, "succeeded")
})

test("a date never gives it, and a wrong map is said with its path", () => {
  const p = project({
    due: flow(ALONE, ", due: 1d, on_due: pay"),
    none: flow("{ alone: true }"),
    zero: flow("{ of: 0 }"),
    key: flow("{ of: 2, solo: true }"),
    low: flow("0"),
  })
  const at = "error nodes.approve.options.0.approvals"
  assert.deepEqual(problems(p.root, "due"), ["error nodes.approve.on_due"])
  assert.deepEqual(problems(p.root, "none"), [`${at}.of`])
  assert.deepEqual(problems(p.root, "zero"), [`${at}.of`])
  assert.deepEqual(problems(p.root, "key"), [`${at}.solo`, "warning nodes.approve.options.0.approvals"])
  assert.deepEqual(problems(p.root, "low"), [at])
})
