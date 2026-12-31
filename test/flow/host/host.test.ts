import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test, type TestContext } from "node:test"
import { gestureResult, HostRunning, hostStatus, sendGesture, startHost } from "../../../src/flow/host/index.ts"
import { readGesture } from "../../../src/flow/web/writes.ts"
import { checkGesture, drainInbox, newId, pruneInbox, resultsDir, writeGesture } from "../../../src/flow/host/inbox.ts"
import { pruneRuns } from "../../../src/flow/host/prune.ts"
import { Triggers } from "../../../src/flow/host/triggers.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { listRuns, readRun } from "../../../src/flow/run/index.ts"
import type { Gesture } from "../../../src/flow/types.ts"

const ONE = "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n"
const ASK = "version: 1\nnodes:\n  a: { type: human, prompt: go }\n"

function project(t: TestContext, flows: Record<string, string>) {
  const base = mkdtempSync(join(tmpdir(), "openflow-host-"))
  const root = join(base, "repo")
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  write(".flows/config.yaml", "version: 1\nproviders: { m: { type: mock } }\n")
  for (const [name, text] of Object.entries(flows)) write(`.flows/flows/${name}.yaml`, text)
  const closers: (() => Promise<void>)[] = []
  t.after(async () => {
    for (const close of closers) await close()
    rmSync(base, { recursive: true, force: true })
  })
  const host = async (options: { schedule?: boolean } = {}) => {
    const h = await startHost({ root, ...options })
    closers.push(h.close)
    return h
  }
  return { root, write, host }
}

async function until(what: () => unknown, ms = 10_000) {
  const end = Date.now() + ms
  while (!what()) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test("one host at a time; it applies the inbox, reloads flows and answers each gesture", async (t) => {
  const p = project(t, {})
  assert.deepEqual(hostStatus(p.root), { running: false })
  const host = await p.host()
  assert.deepEqual(hostStatus(p.root), { running: true, pid: process.pid })
  await assert.rejects(startHost({ root: p.root }), (e: HostRunning) => e.pid === process.pid && e.message.includes(`pid ${process.pid}`))

  p.write(".flows/flows/late.yaml", ASK)
  const sent = sendGesture(p.root, { type: "start", flow: "late", inputs: {} })
  assert.match(sent.run!, /^r-\d{8}-\d{6}-[0-9a-f]{8}$/)
  assert.deepEqual(await gestureResult(p.root, sent.id, 10_000), { ok: true, run: sent.run })
  await until(() => readRun(p.root, sent.run!)?.status === "waiting")
  const bad = sendGesture(p.root, { type: "decide", run: sent.run!, node: "a", choice: "nope" })
  assert.equal((await gestureResult(p.root, bad.id, 10_000) as { error: string }).error, "invalid_choice")
  const gone = sendGesture(p.root, { type: "start", flow: "none", inputs: {} })
  assert.equal((await gestureResult(p.root, gone.id, 10_000) as { error: string }).error, "unknown_flow")
  assert.deepEqual(readdirSync(join(p.root, ".flows", "inbox")).filter((n) => n.endsWith(".json")), [])

  await host.close()
  assert.deepEqual(hostStatus(p.root), { running: false })
})

test("what the page sends for a run passes the inbox, in the name of who is signed in", () => {
  const run = "r-20260102-030405-abcd"
  for (const sent of [{ type: "cancel", run, note: "twice" }, { type: "pause", run }, { type: "resume", run }, { type: "retry", run, node: "a", all: true, resend: true }, { type: "retry", run, accept: true }]) {
    const read = checkGesture(JSON.parse(JSON.stringify(readGesture(sent, "ana"))))
    assert.deepEqual("gesture" in read ? read.gesture : read, { ...sent, by: "ana" })
  }
})

test("two starts of a burst do not get the same run", () => {
  const now = new Date()
  assert.equal(new Set(Array.from({ length: 400 }, () => newId(now))).size, 400)
})

test("a gesture already answered is not applied again, and results expire", async (t) => {
  const p = project(t, {})
  const name = writeGesture(p.root, { type: "pause", run: "r-1" })
  mkdirSync(resultsDir(p.root), { recursive: true })
  writeFileSync(join(resultsDir(p.root), name), '{"ok":true}')
  const applied: Gesture[] = []
  await drainInbox(p.root, async (g) => { applied.push(g); return { ok: true } }, () => {})
  assert.deepEqual(applied, [])
  assert.ok(!existsSync(join(p.root, ".flows", "inbox", name)))
  pruneInbox(p.root, Date.now() + 2 * 3600_000)
  assert.deepEqual(readdirSync(resultsDir(p.root)), [])
})

test("gestures are checked before they reach the engine", () => {
  assert.ok("gesture" in checkGesture({ type: "start", flow: "a", inputs: {}, trigger: "agent" }))
  for (const bad of [null, [], "x", { type: "boom" }, { type: "constructor" }, { type: "start", flow: "a" }, { type: "start", flow: "a", inputs: [] },
    { type: "start", flow: "a", inputs: {}, trigger: "schedule" }, { type: "cancel", run: "../x" }, { type: "pause", run: "r", extra: 1 },
    { type: "decide", run: "r", node: "n", choice: "c", index: -1 }, { type: "decide", run: "r", node: "n", choice: 3 }]) {
    assert.ok("reason" in checkGesture(bad), JSON.stringify(bad))
  }
})

test("triggers count from the first sighting, fire a missed slot once and never overlap", async (t) => {
  const p = project(t, {
    tick: `${ASK}triggers:\n  - { type: schedule, every: 1m }\n  - { type: schedule, cron: "0 * * * *" }\n`,
  })
  const flows = () => loadFlows(p.root, loadConfig(p.root).config)
  const fired: string[] = []
  const host = await p.host({ schedule: false })
  const start = async (flow: string, inputs: {}, run: string) => {
    fired.push(run)
    return host.engine.apply({ type: "start", flow, inputs, run })
  }
  const time = (hour: number, minute: number) => new Date(2026, 0, 1, hour, minute)
  let triggers = new Triggers(p.root, () => {})
  await triggers.tick(flows(), time(8, 30), start)
  assert.equal(fired.length, 0)
  // A restart much later: one run per trigger.
  triggers = new Triggers(p.root, () => {})
  await triggers.tick(flows(), time(15, 30), start)
  await triggers.tick(flows(), time(15, 30), start)
  assert.equal(fired.length, 2)
  await triggers.tick(flows(), time(16, 30), start)
  assert.equal(fired.length, 2, "its own run is still waiting")
  for (const run of fired) await host.engine.apply({ type: "cancel", run })
  await triggers.tick(flows(), time(16, 31), start)
  assert.equal(fired.length, 3, "only the every trigger is due again")
})

test("while_waiting: start lets a run that only waits for people not hold back the next one, and one at work still does", async (t) => {
  const every = (more = "") => `triggers:\n  - { type: schedule, every: 1m${more} }\n`
  const p = project(t, {
    held: `${ASK}${every()}`,
    child: "version: 1\nnodes:\n  a: { type: human, prompt: go }\n  b: { type: wait, duration: 90d }\nedges:\n  - a -> b\n",
    asks: `version: 1\nnodes:\n  c: { type: flow, flow: child }\n${every(", while_waiting: start")}`,
  })
  const flows = () => loadFlows(p.root, loadConfig(p.root).config)
  const host = await p.host({ schedule: false })
  const started = { held: [] as string[], asks: [] as string[] }
  let triggers = new Triggers(p.root, () => {})
  const tick = async (minute: number) => {
    await triggers.tick(flows(), new Date(2026, 0, 1, 8, minute), async (flow, inputs, run) => {
      started[flow as "held" | "asks"].push(run)
      const result = await host.engine.apply({ type: "start", flow, inputs, run })
      await host.engine.idle(run)
      return result
    }, (run) => host.engine.get(run)?.status === "waiting" && host.engine.quiet(run))
    return [started.held.length, started.asks.length]
  }
  assert.deepEqual(await tick(0), [0, 0])
  assert.deepEqual(await tick(2), [1, 1])
  assert.deepEqual(await tick(4), [1, 2], "without the key a run that waits holds back the next")
  // The older of the two is answered and goes on, to a wait that no person ends. The newer one still asks.
  const [older, newer] = started.asks as [string, string]
  const childOf = (run: string) => readRun(p.root, run)!.nodes.c!.children[0]!
  assert.ok((await host.engine.apply({ type: "decide", run: childOf(older), node: "a", choice: "approve" })).ok)
  await until(() => readRun(p.root, childOf(older))!.nodes.b!.status === "waiting")
  triggers = new Triggers(p.root, () => {})
  assert.deepEqual(await tick(6), [1, 2], "an earlier run that went on holds back the next, also after a restart")
  assert.equal(readRun(p.root, newer)!.status, "waiting")
  await host.engine.apply({ type: "cancel", run: older })
  assert.deepEqual(await tick(8), [1, 3])
  await host.engine.apply({ type: "pause", run: newer })
  assert.deepEqual(await tick(10), [1, 3], "a paused run does not only wait for an answer")
})

test("the host fires a schedule with the trigger recorded", async (t) => {
  const p = project(t, { tick: `${ONE}triggers:\n  - { type: schedule, every: 100ms }\n` })
  await p.host()
  await until(() => listRuns(p.root).some((r) => r.trigger === "schedule" && r.status === "succeeded"))
})

test("old finished runs are pruned, except those whose worktree holds work", async (t) => {
  const p = project(t, {
    plain: ONE,
    tree: "version: 1\nnodes:\n  a: { type: agent, provider: m, isolation: worktree, prompt: x }\n",
  })
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
  }
  git(p.root, "init", "-q")
  git(p.root, "commit", "-q", "--allow-empty", "-m", "first")
  const host = await p.host()
  const run = async (flow: string) => {
    const result = await host.engine.apply({ type: "start", flow, inputs: {} })
    assert.ok(result.ok)
    await host.engine.idle(result.run)
    return host.engine.get(result.run!)!
  }
  const plain = await run("plain")
  const clean = await run("tree")
  const dirty = await run("tree")
  const ahead = await run("tree")
  writeFileSync(join(dirty.nodes.a!.worktree!.path, "new.txt"), "x")
  git(ahead.nodes.a!.worktree!.path, "commit", "-q", "--allow-empty", "-m", "work")

  assert.deepEqual(pruneRuns(p.root, 30, Date.now(), () => {}), [])
  const gone = pruneRuns(p.root, 30, Date.now() + 31 * 86_400_000, () => {})
  assert.deepEqual(gone.sort(), [plain.id, clean.id].sort())
  assert.ok(!existsSync(clean.nodes.a!.worktree!.path))
  assert.deepEqual(listRuns(p.root).map((r) => r.id).sort(), [dirty.id, ahead.id].sort())
  assert.match(readFileSync(join(dirty.nodes.a!.worktree!.path, "new.txt"), "utf8"), /x/)
})
