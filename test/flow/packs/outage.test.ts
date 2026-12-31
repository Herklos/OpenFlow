// The support pack with a running host: tickets that come while the question of an outage is open wait for the next round.
import assert from "node:assert/strict"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { listRuns } from "../../../src/flow/run/index.ts"
import { settle, until } from "../host/helpers.ts"
import { project } from "./helpers.ts"

test("tickets that come while the question is open are asked about in the next round, in one question", async (t) => {
  const p = project(t)
  assert.equal(p.cli("init", "--pack", "support", "--provider", "mock").code, 0)
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  await settle()
  // Not `p.cli`: it holds the event loop, and the host that writes the record with it.
  const make = async (kind: string, ...fields: string[]) => {
    const r = await p.start("record", "new", kind, ...fields)
    assert.equal(r.code, 0, r.out + r.err)
  }
  const ticket = (title: string) => make("ticket", `title=${title}`, "outage=OUTG-1")
  const news = async () => {
    const sent = await host.engine.apply({ type: "start", flow: "outage-news", inputs: {} })
    assert.ok(sent.ok, JSON.stringify(sent))
    return sent.run!
  }
  const asked = () => listRuns(p.dir).filter((r) => r.flow === "outage-reply")
  const waiting = () => asked().filter((r) => r.status === "waiting")
  const rows = (run: string) => {
    const request = host.engine.get(run)!.nodes.ask!
    return JSON.stringify(request)
  }
  const send = async (run: string) => {
    const answered = await host.engine.apply({ type: "decide", run, node: "ask", choice: "sent" })
    assert.ok(answered.ok, JSON.stringify(answered))
    await until(() => host.engine.get(run)?.status === "succeeded", 60_000)
  }

  await make("outage", "title=Sign-in is down")
  await ticket("First")
  await ticket("Second")
  await news()
  await until(() => waiting().length === 1, 60_000)
  const first = waiting()[0]!.id

  await ticket("Third")
  await ticket("Fourth")
  const meanwhile = await news()
  await until(() => host.engine.get(meanwhile)?.status === "succeeded", 60_000)
  assert.equal(asked().length, 1, "no second question beside the open one")
  await send(first)

  await news()
  await until(() => waiting().length === 1, 60_000)
  const second = waiting()[0]!.id
  assert.match(rows(second), /Third.*Fourth/s)
  assert.doesNotMatch(rows(second), /First|Second/)
  await send(second)

  const last = await news()
  await until(() => host.engine.get(last)?.status === "succeeded", 60_000)
  assert.equal(asked().length, 2)
  const tickets = listRecords(p.dir, "ticket", loadKinds(p.dir)).records
  assert.deepEqual(tickets.map((r) => r.status), ["waiting", "waiting", "waiting", "waiting"])
  assert.equal(listRuns(p.dir).filter((r) => r.flow === "ticket-waiting").length, 0, "no question for each ticket later")
})
