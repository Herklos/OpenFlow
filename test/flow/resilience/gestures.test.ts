// A host killed between applying a gesture and writing its result reads the gesture again, and does nothing twice.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { gestureResult, sendGesture, type HostGesture } from "../../../src/flow/host/inbox.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { readLog } from "../../../src/flow/records/log.ts"
import { readEvents, readRun } from "../../../src/flow/run/index.ts"
import { project, run } from "../host/helpers.ts"

const FLOWS = {
  ask: `version: 1
nodes:
  ask: { type: human, prompt: Go?, options: [again, stop] }
  more: { type: set, values: { n: 1 } }
edges:
  - ask -> more
  - { from: more, to: ask, when: "true", loop: { max: 3 } }
`,
  talk: "version: 1\nnodes:\n  talk: { type: chat, prompt: Talk, opens: person, provider: m }\n",
  draft: "version: 1\nnodes:\n  draft: { type: agent, prompt: hi, provider: m }\n",
}

const KILLER = new URL("./kill-before-result.mjs", import.meta.url).href
const HOST = new URL("../../../src/flow/host/index.ts", import.meta.url).href

/** Sends the gesture to a host that dies while answering it, then to a second host that finishes. */
async function twice(t: TestContext, root: string, gesture: HostGesture) {
  const { id } = sendGesture(root, gesture)
  const child = `const { startHost } = await import(${JSON.stringify(HOST)}); await startHost({ root: ${JSON.stringify(root)}, log: () => {} }); setTimeout(() => process.exit(3), 15000)`
  const dead = spawnSync(process.execPath, ["--import", KILLER, "--input-type=module", "-e", child], { encoding: "utf8", timeout: 30_000 })
  assert.equal(dead.signal, "SIGKILL", dead.stderr)
  assert.ok(existsSync(join(root, ".flows/inbox", `${id}.json`)), "the gesture is still there")
  const host = await startHost({ root, log: () => {} })
  t.after(() => host.close())
  const result = await gestureResult(root, id, 15_000)
  assert.ok(result?.ok, JSON.stringify(result))
  await host.close()
}

async function setup(t: TestContext) {
  const p = project(t, FLOWS)
  p.write(".flows/kinds/note.yaml", "version: 1\nprefix: NOT\nstatuses: [ { id: open } ]\nfields: { size: { type: number } }\n")
  return p
}

const records = (root: string) => listRecords(root, "note").records

test("a record created, noted and imported once", async (t) => {
  const p = await setup(t)
  await twice(t, p.root, { type: "record", action: "create", kind: "note", title: "one" })
  assert.equal(records(p.root).length, 1)
  await twice(t, p.root, { type: "record", action: "note", kind: "note", id: "NOT-1", text: "seen" })
  assert.equal(readLog(p.root, "note", "NOT-1").entries.filter((e) => e.type === "note").length, 1)
  await twice(t, p.root, { type: "import", kind: "note", rows: [{ row: 2, values: { title: "two" } }, { row: 3, values: { title: "three" } }] })
  assert.deepEqual(records(p.root).map((r) => r.title).sort(), ["one", "three", "two"])
})

test("an answer is not given to the next round, and a message is not said twice", async (t) => {
  const p = await setup(t)
  const first = await p.host()
  const asking = await run(first, "ask")
  const talking = await run(first, "talk")
  await first.close()
  await twice(t, p.root, { type: "decide", run: asking.id, node: "ask", choice: "again" })
  assert.equal(readEvents(p.root, asking.id).filter((e) => e.type === "node_decided").length, 1)
  assert.equal(readRun(p.root, asking.id)!.nodes.ask!.status, "waiting")
  await twice(t, p.root, { type: "say", run: talking.id, node: "talk", text: "hello" })
  assert.equal(readEvents(p.root, talking.id).filter((e) => e.type === "chat_message" && e.data.by === "person").length, 1)
})

test("an evaluation case is added once", async (t) => {
  const p = await setup(t)
  const first = await p.host()
  const done = await run(first, "draft")
  await first.close()
  await twice(t, p.root, { type: "eval_add", run: done.id, node: "draft" })
  assert.equal(readdirSync(join(p.root, ".flows/evals")).length, 1)
  assert.equal(readFileSync(join(p.root, ".flows/evals/draft-draft.yaml"), "utf8").match(/name: from /g)!.length, 1)
})
