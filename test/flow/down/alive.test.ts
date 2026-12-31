// The host says when it was away and what that meant; and it keeps the computer awake while a run works.
import assert from "node:assert/strict"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { createAlive, lastRestart } from "../../../src/flow/down/alive.ts"
import { awakeCommand, createAwake } from "../../../src/flow/down/awake.ts"
import { restartWords } from "../../../src/flow/down/words.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { CONFIG, project, settle, until } from "../host/helpers.ts"

const HOURLY = "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\ntriggers: [{ type: schedule, every: 1h }]\n"
const HOUR = 3_600_000

test("a stop is told with what was missed, by the log, status and a notification", async (t) => {
  const heard = "require('fs').appendFileSync('heard.ndjson', require('fs').readFileSync(0, 'utf8') + '\\n')"
  const p = project(t, { f: HOURLY }, `${CONFIG}notify: [{ on: [restarted], command: ${JSON.stringify([process.execPath, "-e", heard])} }]\n`)
  await (await p.host()).close()
  assert.equal(lastRestart(p.root), undefined)
  const state = (name: string) => join(p.root, ".flows/state", name)
  const ago = new Date(Date.now() - 3.5 * HOUR).toISOString()
  const [key] = Object.keys(JSON.parse(readFileSync(state("triggers.json"), "utf8")))
  writeFileSync(state("triggers.json"), JSON.stringify({ [key!]: { last: ago } }))
  writeFileSync(state("host.json"), JSON.stringify({ beat: ago }))
  const host = await p.host()
  const found = lastRestart(p.root)!
  assert.deepEqual([found.how, found.from, found.cut, found.missed], ["cut", ago, [], [{ flow: "f", times: 3 }]])
  assert.match(p.logs.join("\n"), /OpenFlow was cut off from .*: 3 scheduled starts missed \(f\), each flow starts once/)
  await until(() => existsSync(join(p.root, "heard.ndjson")))
  await settle()
  const told = readFileSync(join(p.root, "heard.ndjson"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
  assert.deepEqual(told.map((one) => [one.event, one.how, one.starts_missed, one.steps_cut]), [["restarted", "cut", 3, 0]])
  assert.equal(p.runs("f").length, 1)
  await host.close()
})

test("a stop by a person with nothing lost is no news, a sleep that missed something is", (t) => {
  const p = project(t, { f: HOURLY })
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  let time = Date.now() - 12 * HOUR
  const lines: string[] = []
  const open = () => createAlive(p.root, () => new Date(time), (line) => lines.push(line))
  const first = open()
  first.up([])
  first.end()
  time += 2 * HOUR
  const second = open()
  second.up([])
  assert.deepEqual(lines, [])
  time += 60_000
  second.tick(flows)
  time += 3 * HOUR
  second.tick(flows)
  assert.equal(lines.length, 1)
  assert.match(lines[0]!, /^the computer slept from /)
})

test("a second stop that lost nothing does not hide what the first one cost", (t) => {
  const p = project(t, { f: HOURLY })
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  const start = Date.parse("2027-03-01T03:30:00Z")
  let at = start
  const lines: string[] = []
  const alive = () => createAlive(p.root, () => new Date(at), (line) => lines.push(line))
  alive().up(flows)
  at += 3 * HOUR
  alive().up(flows)
  const first = lastRestart(p.root, at)!
  assert.equal(first.missed.length, 1)
  at += 120_000
  alive().up(flows)
  assert.equal(lines.length, 2, "both are in the log")
  assert.deepEqual(lastRestart(p.root, at), first)
  at += 6 * HOUR
  alive().up(flows)
  assert.ok(lastRestart(p.root, at)!.missed[0]!.times > first.missed[0]!.times, "the next one that lost something is what is shown")
})

test("the config takes keep_awake as yes or no, and a notification of a restart", (t) => {
  const errors = (text: string) => loadConfig(project(t, {}, `${CONFIG}${text}`).root).problems.filter((one) => one.severity === "error").map((one) => `${one.path}: ${one.message}`)
  assert.deepEqual(errors("keep_awake: true\nnotify: [{ on: [restarted], command: [true] }]\n".replace("[true]", "['true']")), [])
  assert.match(errors("keep_awake: maybe\n").join(), /keep_awake/)
})

test("a stop is said in one sentence", () => {
  const cut = { run: "r", flow: "f", node: "n", asks: false }
  const base = { from: "2026-12-31T02:10:00Z", to: "2026-12-31T08:00:00Z", how: "cut" as const, missed: [] }
  assert.equal(restartWords({ ...base, cut: [cut, { ...cut, asks: true }] }), "OpenFlow was cut off from 2026-12-31 02:10 to 2026-12-31 08:00: 2 steps cut, 1 of them with a question for you")
  assert.match(restartWords({ ...base, cut: [] }), /no step was cut and no start missed$/)
})

test("the computer is kept awake while a run works, and a missing command is said once", async () => {
  assert.deepEqual(awakeCommand("darwin", 42), ["/usr/bin/caffeinate", "-i", "-w", "42"])
  assert.equal(awakeCommand("win32", 42), undefined)
  const lines: string[] = []
  const awake = createAwake((line) => lines.push(line), [process.execPath, "-e", "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)", `/tmp/awake-${process.pid}`])
  awake.tick(false)
  awake.tick(true)
  await until(() => existsSync(`/tmp/awake-${process.pid}`) && readFileSync(`/tmp/awake-${process.pid}`, "utf8"))
  const pid = Number(readFileSync(`/tmp/awake-${process.pid}`, "utf8"))
  awake.tick(true)
  awake.tick(false)
  await until(() => { try { process.kill(pid, 0); return false } catch { return true } })
  assert.deepEqual(lines, [])
  const none = createAwake((line) => lines.push(line), ["/no/such/program"])
  none.tick(true)
  await until(() => lines.length)
  none.tick(true)
  await new Promise((done) => setTimeout(done, 50))
  assert.deepEqual(lines, ["keep_awake: /no/such/program could not be run (ENOENT), so the computer may fall asleep"])
})
