import { test } from "node:test"
import assert from "node:assert/strict"
import { keyIn } from "../../../../apps/openflow/src/api/token.ts"
import { CONNECTION_STATES, EXAMPLE_YAML, orderConnections, replaceConnection, testedText } from "../../../../apps/openflow/src/settings/connections.ts"
import { findModels, nextStep, providerLine, providerState, shownProviders , type Offer } from "../../../../apps/openflow/src/settings/providers.ts"
import { capReached, capShare, dollars, flowRows, idleFlow, leftText, parseCap, todayText, uncoveredText, unpricedText } from "../../../../apps/openflow/src/settings/spending.ts"
import type { ConnectionRow } from "../../../../src/flow/web/contract-settings.ts"
import type { LimitRow, LimitsPayload } from "../../../../src/flow/web/contract.ts"

const row = (more: Partial<LimitRow> = {}): LimitRow => ({ level: "flow", name: "a", day_cost_usd: null, spent: 0, left: null, unknown: 0, base: "x", ...more })

test("what is left of a cap is said in words", () => {
  assert.equal(leftText(row()), "No cap")
  assert.equal(leftText(row({ day_cost_usd: 5, spent: 2 })), "$3.00 left")
  assert.equal(leftText(row({ day_cost_usd: 5, spent: 5 })), "Reached, runs wait")
  assert.equal(capReached(row({ day_cost_usd: 0 })), true)
  assert.equal(capShare(row({ day_cost_usd: 0 })), 1)
  assert.equal(capShare(row({ day_cost_usd: 4, spent: 1 })), 0.25)
  assert.equal(capShare(row({ spent: 1 })), 0)
  assert.equal(unpricedText(0), "")
  assert.equal(unpricedText(1), "1 call has no known price and is not counted")
  assert.equal(unpricedText(3), "3 calls have no known price and are not counted")
})

test("a cap is typed as money", () => {
  assert.equal(dollars(0.3), "$0.30")
  assert.equal(dollars(0.004), "$0.004")
  assert.equal(dollars(0), "$0.00")
  assert.equal(parseCap(" $5 "), 5)
  assert.equal(parseCap("2,50"), 2.5)
  assert.equal(parseCap(".5"), 0.5)
  assert.equal(parseCap("0"), 0)
  for (const bad of ["", "-1", "1e3", "five", "1.000,5", "1,500", "Infinity"]) assert.equal(parseCap(bad), null)
})

test("flows with nothing to say are folded, and search finds them", () => {
  const rows = [row({ level: "all", name: "" }), row({ name: "idle", title: "Idle one" }), row({ name: "spent", spent: 1 }), row({ name: "capped", day_cost_usd: 2 })]
  assert.equal(idleFlow(rows[1]!), true)
  assert.deepEqual(flowRows(rows, false, "").map((r) => r.name), ["spent", "capped"])
  assert.deepEqual(flowRows(rows, true, " idle ").map((r) => r.name), ["idle"])
})

test("today and the providers no cap covers", () => {
  const data: LimitsPayload = { since: "", unpriced: "ask", resets_at: "nonsense", uncovered: ["mistral", "xai"], rows: [row({ level: "all", name: "", spent: 6.42 }), row({ level: "provider", name: "mistral", title: "Mistral" })] }
  assert.equal(todayText(data), "$6.42 spent today.")
  assert.match(todayText({ ...data, resets_at: new Date(2026, 0, 2).toISOString() }), /ends at 00:00 your time/)
  assert.equal(uncoveredText(data), "No cap covers Mistral, xai, so they can spend without limit.")
  assert.equal(uncoveredText({ ...data, uncovered: [] }), "")
})

const provider = (id: string, more: Partial<Offer> = {}): Offer => ({ id, name: id, signed_in: false, models: [], flows: [], ...more })

test("providers: signed in first, a long list folded and searched", () => {
  const few = [provider("b"), provider("a", { flows: ["f"] }), provider("c", { signed_in: true })]
  assert.deepEqual(shownProviders(few, false, "").map((p) => p.id), ["c", "a", "b"])
  const many = [...few, ...Array.from({ length: 10 }, (_, i) => provider(`p${i}`))]
  assert.deepEqual(shownProviders(many, false, "").map((p) => p.id), ["c", "a"])
  assert.equal(shownProviders(many, true, "").length, 13)
  assert.deepEqual(shownProviders(many, true, "p7").map((p) => p.id), ["p7"])
})

test("a provider says its state and its next step", () => {
  assert.equal(providerState(provider("a")).word, "Not signed in")
  assert.equal(nextStep(provider("a", { next: "set A_KEY in the environment of openflow" })).copy, "A_KEY")
  assert.equal(nextStep(provider("a", { next: "opencode auth login a, or set A_KEY in the environment of openflow" })).copy, "opencode auth login a")
  assert.equal(nextStep(provider("a", { next: "add the provider a to opencode.json" })).say, "Add the provider a to opencode.json.")
  assert.equal(providerLine(provider("a", { models: [{ ref: "a/m" }], flows: ["x", "y"] })), "1 model, used by 2 flows")
  assert.deepEqual(findModels([{ ref: "a/large" }, { ref: "a/Small" }], "small").map((m) => m.ref), ["a/Small"])
})

test("connections: what needs a person comes first, and a test replaces its row", () => {
  const c = (name: string, state: ConnectionRow["state"]): ConnectionRow => ({ name, type: "http", target: "", state, secrets: [], used_by: [] })
  const list = [c("a", "ok"), c("b", "missing"), c("c", "failed"), c("d", "unchecked")]
  assert.deepEqual(orderConnections(list).map((x) => x.name), ["c", "b", "d", "a"])
  assert.equal(replaceConnection(list, c("b", "ok"))[1]!.state, "ok")
  assert.equal(testedText({ ...c("a", "ok"), title: "Help desk" }), "Tested Help desk: works.")
  assert.equal(CONNECTION_STATES.missing.word, "Needs a secret")
  assert.match(EXAMPLE_YAML, /Bearer \$\{\{ secret\.helpdesk \}\}/)
})

test("a key is read from what a person pastes", () => {
  assert.equal(keyIn("  abc_-1 "), "abc_-1")
  assert.equal(keyIn("http://127.0.0.1:4400/#t=abc"), "abc")
  assert.equal(keyIn("OPENFLOW_KEY=abc"), "abc")
  for (const none of ["", "http://127.0.0.1:4400/", "two words", "http://127.0.0.1:4400/#x=1"]) assert.equal(keyIn(none), "")
})
