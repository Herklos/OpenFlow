// The operations pack with a running host: a burst of alerts, the question the record trigger asks, and resolved.
import assert from "node:assert/strict"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { getRecord, listRecords } from "../../../src/flow/records/store.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRuns } from "../../../src/flow/run/index.ts"
import { settle, until } from "../host/helpers.ts"
import { project } from "./helpers.ts"

test("a burst makes one incident and one question for each alert, and resolved lets the review go on", async (t) => {
  const p = project(t)
  assert.equal(p.cli("init", "--pack", "operations", "--provider", "mock").code, 0)
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  // The record trigger only notes what is there when it is first seen.
  await settle()
  const kinds = loadKinds(p.dir)
  const incidents = () => listRecords(p.dir, "incident", kinds).records
  const runs = (flow: string) => listRuns(p.dir).filter((r) => r.flow === flow)
  const send = async (inputs: Record<string, string>) => {
    const sent = await host.engine.apply({ type: "start", flow: "ops-alert", inputs })
    assert.ok(sent.ok, JSON.stringify(sent))
    return sent.run!
  }
  const ended = (ids: string[]) => until(() => ids.every((id) => host.engine.get(id)?.status === "succeeded"), 60_000)

  const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => send({ title: `Disk ${60 + i}% full on db-${i % 3}` })))
  await ended(burst)
  assert.deepEqual(incidents().map((r) => r.fields.seen).sort(), [10, 10, 10])
  await until(() => runs("ops-alert-incident").length === 3 && runs("ops-alert-incident").every((r) => r.status === "waiting"), 30_000)

  await ended([await send({ title: "Disk 99% full on db-0" })])
  await settle()
  assert.equal(runs("ops-alert-incident").length, 3, "a repeat asks nothing")

  const id = incidents().find((r) => r.fields.alert === "disk full on db-0")!.id
  const asked = runs("ops-alert-incident").find((r) => host.engine.get(r.id)!.inputs.incident === id)!
  const answered = await host.engine.apply({ type: "decide", run: asked.id, node: "severity", choice: "sev1" })
  assert.ok(answered.ok, JSON.stringify(answered))
  await until(() => host.engine.get(asked.id)!.nodes.wait?.status === "waiting")

  await ended([await send({ title: "Disk 12% full on db-0", state: "resolved" })])
  await ended([asked.id])
  const closed = getRecord(p.dir, kinds.find((k) => k.name === "incident")!.def!, id)!.record
  assert.equal(closed.status, "closed")
  assert.equal(closed.fields.severity, "sev1")
  assert.equal(host.engine.get(asked.id)!.nodes.review?.status, "succeeded")
  assert.equal(runs("ops-alert-incident").length, 3)
})
