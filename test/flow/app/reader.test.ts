import { test } from "node:test"
import assert from "node:assert/strict"
import { isMine, mineFirst, mineWhere, namesOf, whoFields } from "../../../apps/openflow/src/model/reader/me.ts"
import { fresh, noticeKey, noticeOf } from "../../../apps/openflow/src/model/reader/notices.ts"
import { needAbout } from "../../../apps/openflow/src/model/node-text.ts"
import { deadlineOf } from "../../../apps/openflow/src/records/model/records.ts"
import { MINE, readFilters, startValues, whereOf } from "../../../apps/openflow/src/records/model/filters.ts"
import { evaluate, truthy } from "../../../src/flow/def/expr-eval.ts"
import type { KindDef } from "../../../src/flow/types.ts"
import type { NeedItem } from "../../../src/flow/web/contract.ts"

const kind: KindDef = {
  version: 1, name: "deal", prefix: "DEAL", title_field: "title", statuses: [{ id: "open" }],
  fields: {
    owner: { type: "string" }, decided_by: { type: "string" }, notice_by: { type: "string", format: "date", deadline: true }, ends: { type: "string", format: "date", deadline: true },
    contact: { type: "string" }, reviewer: { type: "string", enum: ["a", "b"] },
  },
}
const need = (n: number, more: { assignee?: string; prompt?: string; flow?: string; run?: string } = {}): NeedItem =>
  ({ run: more.run ?? `r${n}`, flow: more.flow ?? "intake", node: "ask", request: { prompt: more.prompt ?? "", options: [], fields: {}, since: `2026-12-26T07:0${n}:00Z`, kind: "human", ...(more.assignee ? { assignee: more.assignee } : {}) } })

test("a name is the same in any case, and a team can be added to it", () => {
  assert.deepEqual(namesOf(" Kim, finance,,kim "), ["kim", "finance"])
  assert.ok(isMine("KIM", "Kim, finance") && isMine("Sam, Finance", "Kim, finance"))
  assert.ok(!isMine("Kimberly", "Kim") && !isMine(undefined, "Kim") && !isMine("", "") && !isMine("Kim", ""))
  assert.deepEqual(mineFirst([1, 2, 3, 4], (n) => n % 2 === 0), [2, 4, 1, 3])
})

test("records in the reader's name are found by the fields that say who, and by no other", () => {
  assert.deepEqual(whoFields(kind), ["owner", "decided_by"])
  const holds = (me: string, record: Record<string, string | null>) => truthy(evaluate(whereOf(kind, { [MINE]: "1" }, undefined, me) ?? "true", { record: { owner: null, decided_by: null, contact: null, ...record } }))
  assert.ok(holds('Kim, "x"', { owner: "kim " }) && holds("Kim", { decided_by: "KIM" }))
  assert.ok(!holds("Kim", { contact: "Kim" }) && !holds("Kim", {}))
  assert.equal(mineWhere(kind, " "), undefined)
  assert.equal(mineWhere({ fields: { contact: { type: "string" } } }, "Kim"), undefined)
  assert.deepEqual(readFilters(kind, ":mine=1&nope=1"), { [MINE]: "1" })
  assert.deepEqual(startValues(kind, { [MINE]: "1" }, "Kim, finance"), { owner: "Kim" })
  assert.deepEqual(startValues(kind, { [MINE]: "1" }), {})
})

test("the nearest deadline of a record", () => {
  assert.deepEqual(deadlineOf(kind, { fields: { ends: "2027-02-01", notice_by: "2027-01-01" } }), { field: "notice_by", day: "2027-01-01" })
  assert.deepEqual(deadlineOf(kind, { fields: { ends: "soon" } }), {})
})

test("a request says what it is about in its first words", () => {
  assert.equal(needAbout(need(1, { prompt: "\n## **HTSK-2** [Boiler](x) check, due_on `today`\nmore" })), "HTSK-2 Boiler check, due_on today")
  assert.equal(needAbout(need(1)), "")
})

test("a notification is for what began to wait, and leaves out what is for somebody else", () => {
  const all = [need(1), need(2, { assignee: "Kim" }), need(3, { assignee: "Sam" })]
  assert.deepEqual(fresh(new Set([noticeKey(all[0]!)]), all, "").map((n) => n.run), ["r2", "r3"])
  assert.deepEqual(fresh(new Set(), all, "kim").map((n) => n.run), ["r1", "r2"])
})

test("a notification names flows and steps, never the question", () => {
  const titles = { intake: "Take in a request" }
  assert.deepEqual(noticeOf([need(1, { prompt: "secret" })], titles), { title: "Take in a request", body: "“Ask” waits for you.", href: "/run?id=r1&node=ask" })
  assert.equal(noticeOf([need(1, { run: "r" }), need(2, { run: "r" })], titles).body, "2 questions wait for you at “Ask”.")
  const many = noticeOf([need(1), need(2, { flow: "b" }), need(3, { flow: "c" }), need(4, { flow: "d" }), need(5, { flow: "d" })], titles)
  assert.deepEqual(many, { title: "5 requests wait for you", body: "Take in a request, b, c and 1 more", href: "/needs" })
})
