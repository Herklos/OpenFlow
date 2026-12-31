// The support pack with a running host: an open question holds up its own outage and no other.
import assert from "node:assert/strict"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { listRuns } from "../../../src/flow/run/index.ts"
import { settle, until } from "../host/helpers.ts"
import { project } from "./helpers.ts"

test("tickets that come while a question is open wait for the next round, and another outage is asked about meanwhile", async (t) => {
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
  const ticket = (title: string, outage = "OUTG-1") => make("ticket", `title=${title}`, `outage=${outage}`)
  const news = async () => {
    const sent = await host.engine.apply({ type: "start", flow: "outage-news", inputs: {} })
    assert.ok(sent.ok, JSON.stringify(sent))
    await until(() => host.engine.get(sent.run!)?.status === "succeeded", 60_000)
    // The mark it leaves is seen by the record trigger a moment later.
    await settle()
  }
  const followers = () => listRuns(p.dir).filter((r) => r.flow === "ticket-waiting")
  const at = (run: string, node: string) => host.engine.get(run)?.nodes[node]?.status === "waiting"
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
  await make("outage", "title=Export is down")
  await ticket("First")
  await ticket("Second")
  await news()
  await until(() => waiting().length === 1, 60_000)
  const first = waiting()[0]!.id

  await ticket("Third")
  await ticket("Fourth")
  await ticket("Elsewhere", "OUTG-2")
  await news()
  await until(() => waiting().length === 2, 60_000)
  assert.equal(asked().length, 2, "the other outage is asked about, and no second question beside the open one")
  const other = waiting().find((r) => r.id !== first)!.id
  assert.match(rows(other), /Elsewhere/)
  await send(other)
  await send(first)

  await news()
  await until(() => waiting().length === 1, 60_000)
  const second = waiting()[0]!.id
  assert.match(rows(second), /Third.*Fourth/s)
  assert.doesNotMatch(rows(second), /First|Second/)
  await send(second)

  await news()
  assert.equal(asked().length, 3)
  // Those that got the reply to all wait for the end of their outage, with no question of their own.
  await until(() => followers().length === 5 && followers().every((r) => at(r.id, "over")), 60_000)
  const over = await host.engine.apply({ type: "start", flow: "outage-reply", inputs: { outage: "OUTG-1", stage: "over" } })
  assert.ok(over.ok, JSON.stringify(over))
  await until(() => at(over.run!, "ask"), 60_000)
  await send(over.run!)
  await until(() => followers().filter((r) => r.status === "succeeded").length === 4, 60_000)
  assert.ok(followers().every((r) => !host.engine.get(r.id)!.nodes.ask?.request))

  // Answered on its own after the outage is over, a ticket is followed as any other.
  const set = async (...fields: string[]) => {
    const r = await p.start("record", "set", "TCK-1", ...fields)
    assert.equal(r.code, 0, r.out + r.err)
    await settle()
  }
  await set("status=new")
  await set("status=waiting", "reply=Please try again.")
  await until(() => followers().some((r) => host.engine.get(r.id)!.inputs.ticket === "TCK-1" && at(r.id, "answer")), 60_000)
  const tickets = listRecords(p.dir, "ticket", loadKinds(p.dir)).records
  assert.deepEqual(tickets.map((r) => r.status).sort(), ["solved", "solved", "solved", "waiting", "waiting"])
})
