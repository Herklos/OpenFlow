// What a flow test of the project pack cannot show: two runs after each other, and who may answer.
import assert from "node:assert/strict"
import { userInfo } from "node:os"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { applyRecord } from "../../../src/flow/records/gesture.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { listRuns, readNeeds } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { project } from "./helpers.ts"

function start(t: Parameters<typeof project>[0]) {
  const p = project(t)
  const ok = (...args: string[]) => {
    const r = p.cli(...args)
    assert.equal(r.code, 0, r.out + r.err)
    return r.out
  }
  ok("init", "--pack", "project", "--provider", "mock")
  const waiting = (): { run: string; flow: string }[] => JSON.parse(ok("needs", "--json")).needs.map((n: { run: string; flow: string }) => ({ run: n.run, flow: n.flow }))
  return { ...p, ok, waiting }
}

test("a late task is asked about once for its date: not again while the question is open, nor after it was left", (t) => {
  const p = start(t)
  p.ok("record", "new", "task", "title=Sweep", "due=2020-01-01")
  assert.equal(p.cli("run", "project-reminders").code, 3)
  const [open, ...more] = p.waiting()
  assert.deepEqual([open?.flow, more.length], ["project-late-task", 0])
  assert.equal(p.cli("run", "project-reminders").code, 0)
  assert.equal(p.waiting().length, 1, "the open question is not asked a second time")
  p.ok("decide", open!.run, "later")
  assert.equal(p.cli("run", "project-reminders").code, 0)
  assert.deepEqual(p.waiting(), [], "nor is the answered one")
  p.ok("record", "set", "TASK-1", "due=2020-02-01")
  assert.equal(p.cli("run", "project-reminders").code, 3, "a new date that passes is asked about")
})

test("a date changed while the question for the old one is open is asked about too, once: tasks, milestones and risks", (t) => {
  const p = start(t)
  p.ok("record", "new", "project", "title=Roof", "status=active")
  p.ok("record", "new", "milestone", "title=Permit", "project=PROJ-1", "due=2020-01-01")
  p.ok("record", "new", "task", "title=Sweep", "project=PROJ-1", "milestone=MIL-1", "due=2020-01-01")
  p.ok("record", "new", "project-risk", "title=Rain", "project=PROJ-1", "look_on=2020-01-01")
  const flows = ["project-late-task", "project-near-milestone", "project-risk"]
  const asked = () => p.waiting().map((n) => n.flow).sort()
  assert.equal(p.cli("run", "project-reminders").code, 3)
  assert.deepEqual(asked(), flows)
  const old = p.waiting()
  p.ok("record", "set", "TASK-1", "due=2020-02-01")
  p.ok("record", "set", "MIL-1", "due=2020-02-01")
  p.ok("record", "set", "RISK-1", "look_on=2020-02-01")
  assert.equal(p.cli("run", "project-reminders").code, 3, "the new dates are asked about")
  assert.deepEqual(asked(), [...flows, ...flows].sort())
  assert.equal(p.cli("run", "project-reminders").code, 0)
  assert.equal(p.waiting().length, 6, "neither date is asked about a second time while its question is open")
  // 3: the run that asked still waits for its other questions.
  const leave = (run: string) => assert.ok([0, 3].includes(p.cli("decide", run, "later").code!))
  for (const { run } of old) leave(run)
  assert.deepEqual(asked(), flows, "the questions for the new dates stay")
  for (const { run } of p.waiting()) leave(run)
  assert.equal(p.cli("run", "project-reminders").code, 0)
  assert.deepEqual(asked(), [], "nor once they are answered")
})

test("by the schedule of a host: an open question holds back neither the next morning nor the next Friday, and nothing is asked twice", { timeout: 80_000 }, async (t) => {
  const p = start(t)
  const root = p.dir
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml").replace(/^timezone:.*\n/m, "")}\ntimezone: UTC\n`)
  // 5 March 2027 is a Friday.
  let clock = new Date("2027-03-04T07:00:00Z")
  const record = (action: "create" | "update", kind: string, values: { id?: string; title?: string; status?: string; fields?: Record<string, Json> }) => {
    const done = applyRecord(root, { type: "record", action, kind, ...values }, clock)
    assert.ok(done.ok, JSON.stringify(done))
  }
  record("create", "project", { title: "Roof", status: "active" })
  record("create", "task", { title: "Sweep", fields: { project: "PROJ-1", due: "2027-03-02" } })
  record("create", "task", { title: "Paint", fields: { project: "PROJ-1", due: "2027-03-04" } })
  record("create", "project-risk", { title: "Rain", fields: { project: "PROJ-1", look_on: "2027-03-02" } })
  const host = await startHost({ root, now: () => clock, log: () => {} })
  t.after(() => host.close())

  type Fired = { last: string; run?: string }
  const fired = (flow: string): Fired | undefined => {
    try { return Object.entries(JSON.parse(p.read(".flows/state/triggers.json")) as Record<string, Fired>).find(([key]) => key.startsWith(`${flow}#`))?.[1] } catch { return }
  }
  const until = async (what: () => unknown) => {
    for (const end = Date.now() + 15_000; !what(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, `timed out waiting for ${what}`)
  }
  const at = async (time: string, flow: string) => {
    const before = fired(flow)?.run
    clock = new Date(time)
    await until(() => fired(flow)?.last === clock.toISOString())
    const run = fired(flow)!.run!
    assert.notEqual(run, before, `${flow} starts at ${time}`)
    await until(() => host.engine.get(run))
    await host.engine.idle(run)
  }
  /** What waits, as the values the asking flow was started with. */
  const asked = () => readNeeds(root).map((need) => Object.values(host.engine.get(need.run)!.inputs).join(" ")).sort()
  const answer = async (inputs: string, choice: string, fields: Record<string, Json> = {}) => {
    const need = readNeeds(root).find((one) => Object.values(host.engine.get(one.run)!.inputs).join(" ") === inputs)!
    const done = await host.engine.apply({ type: "decide", run: need.run, node: need.node, choice, fields })
    assert.ok(done.ok, JSON.stringify(done))
    await host.engine.idle(need.run)
  }
  const read = (kind: string) => listRecords(root, kind).records

  await until(() => fired("project-reminders") && fired("project-weekly"))
  await at("2027-03-04T08:00:00Z", "project-reminders")
  assert.deepEqual(asked(), ["RISK-1 2027-03-02", "TASK-1 2027-03-02"])

  record("update", "task", { id: "TASK-1", fields: { due: "2027-03-03" } })
  record("update", "project-risk", { id: "RISK-1", fields: { look_on: "2027-03-05" } })
  await at("2027-03-05T08:00:00Z", "project-reminders")
  const five = ["RISK-1 2027-03-02", "RISK-1 2027-03-05", "TASK-1 2027-03-02", "TASK-1 2027-03-03", "TASK-2 2027-03-04"]
  assert.deepEqual(asked(), five, "the changed dates and the newly late task are asked about, and nothing a second time")

  await at("2027-03-05T15:00:00Z", "project-weekly")
  await at("2027-03-08T08:00:00Z", "project-reminders")
  assert.deepEqual(asked(), ["PROJ-1 2027-03-05", ...five])

  await answer("TASK-1 2027-03-03", "done")
  await answer("TASK-1 2027-03-02", "blocked", { waits_for: "The city" })
  await answer("RISK-1 2027-03-05", "closed")
  await answer("RISK-1 2027-03-02", "open", { look_on: "2027-04-01" })
  assert.equal(read("task").find((one) => one.id === "TASK-1")!.status, "done", "an old question does not undo the newer answer")
  assert.equal(read("project-risk")[0]!.status, "closed")
  await answer("TASK-2 2027-03-04", "later")

  await at("2027-03-09T08:00:00Z", "project-reminders")
  assert.deepEqual(asked(), ["PROJ-1 2027-03-05"], "what was answered is not asked again")
  await at("2027-03-12T15:00:00Z", "project-weekly")
  assert.deepEqual(asked(), ["PROJ-1 2027-03-05", "PROJ-1 2027-03-12"], "the next Friday's status comes while the old one is open")
  await answer("PROJ-1 2027-03-12", "keep")
  await answer("PROJ-1 2027-03-05", "keep")
  assert.deepEqual(read("project-report").map((one) => one.fields.day).sort(), ["2027-03-05", "2027-03-12"])

  const starts = listRuns(root).filter((run) => run.trigger === "parent" && run.flow !== "project-budget").map((run) => `${run.flow} ${Object.values(run.inputs).join(" ")}`)
  assert.equal(new Set(starts).size, starts.length, "each date and each week had one question")
})

test("nobody approves their own hours", (t) => {
  const p = start(t)
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml")}\npeople:\n  ana: { name: Ana, login: ${JSON.stringify(userInfo().username)}, manage: true }\n  ben: { name: Ben, manage: true }\n`)
  p.ok("record", "new", "project", "title=Roof", "owner=ana", "status=active")
  assert.equal(p.cli("run", "project-hours", "project=PROJ-1", "hours=2").code, 3)
  const refused = p.cli("decide", p.waiting()[0]!.run, "approve")
  assert.notEqual(refused.code, 0)
  assert.match(refused.out + refused.err, /Ana may not answer this: it is for Ben/)
})
