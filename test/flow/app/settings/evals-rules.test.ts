import { test } from "node:test"
import assert from "node:assert/strict"
import { decodeStreamEvent, evalsKey, initialLive, liveReducer } from "../../../../apps/openflow/src/model/stream.ts"
import { agreed, pickedOf, planText, progressText } from "../../../../apps/openflow/src/settings/evals/plan.ts"
import { choiceLabel, countText, stepLabel } from "../../../../apps/openflow/src/settings/project/rules.ts"
import type { FlowDef } from "../../../../src/flow/types.ts"
import type { EvalPlanPayload, EvalProgress } from "../../../../src/flow/web/contract.ts"

const plan = (calls: number, cost: number, unpriced: number) => ({ case_runs: 4, total: { cases: 2, calls, cost_usd: cost, unpriced_calls: unpriced } }) as EvalPlanPayload

test("only choices that differ from the file are sent", () => {
  const file = { models: "writer, big", prompts: "", repeat: "1" }
  assert.deepEqual(pickedOf(file, file), {})
  assert.deepEqual(pickedOf({ models: " writer,big ", prompts: "a.md", repeat: "3" }, file), { prompts: ["a.md"], repeat: 3 })
  assert.deepEqual(pickedOf({ models: "", prompts: "", repeat: "" }, file), {})
  assert.deepEqual(pickedOf({ models: "big, big", prompts: "", repeat: "1" }, file), { models: ["big"] })
})

test("nothing starts without a plan, a limit, and a yes to calls without a price", () => {
  assert.match(agreed(undefined, "2", true).why!, /cost/)
  for (const bad of ["", "0", "two"]) assert.match(agreed(plan(4, 1, 0), bad, false).why!, /most/)
  assert.deepEqual(agreed(plan(4, 1, 0), "2.50", false), { limit: 2.5 })
  assert.match(agreed(plan(4, 0, 4), "2", false).why!, /no known price/)
  assert.deepEqual(agreed(plan(4, 0, 4), "2", true), { limit: 2 })
})

test("a cost that is not known is said, before and during", () => {
  assert.match(planText(plan(4, 0, 4)), /cost not known/)
  assert.match(planText(plan(4, 1, 1)), /1\.00.*1 call not priced/)
  const at = (more: Partial<EvalProgress>) => progressText({ done: 1, total: 4, calls: 0, spent_usd: 0, unpriced_calls: 0, max_cost_usd: 2, ...more } as EvalProgress)
  assert.match(at({}), /^1 of 4 answers done\. Spent: nothing yet, of at most .*2\.00/)
  assert.match(at({ calls: 1, unpriced_calls: 1 }), /Spent: not known/)
})

test("an evaluation that moves refetches only what shows evaluations", () => {
  const event = decodeStreamEvent("eval", JSON.stringify({ name: "a", running: true, done: 1, total: 2, spent_usd: 0 }))!
  const next = liveReducer(initialLive, { type: "event", event })
  assert.notEqual(evalsKey(next), evalsKey(initialLive))
  assert.equal(next.flows, initialLive.flows)
})

test("a rule is said with the names a person knows", () => {
  const def = { nodes: [{ id: "approve", type: "human", title: "Approve it", options: [{ id: "ok", label: "Pay" }] }] } as unknown as FlowDef
  assert.equal(choiceLabel(def, "approve", "ok"), "Pay")
  assert.equal(choiceLabel(def, "gone", "ok"), "ok")
  assert.equal(stepLabel(def, "approve"), "Approve it")
  assert.equal(countText(3, 20), "3 answered today, at most 20")
  assert.match(countText(20, 20), /waits for a person/)
  assert.equal(countText(0), "None answered today")
})
