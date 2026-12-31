// What a power cut can leave: empty state files, a damaged journal, a start that was only written down.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { writeSafely, writeTogether } from "../../../src/flow/disk/write.ts"
import { afterStop } from "../../../src/flow/down/listed.ts"
import { stateFile } from "../../../src/flow/host/state.ts"
import { Triggers, type Fired } from "../../../src/flow/host/triggers.ts"
import { listRuns } from "../../../src/flow/run/index.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { CONFIG, project, run, settle, until } from "../host/helpers.ts"

const ONE = "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n"
const HOURLY = `${ONE}triggers: [{ type: schedule, every: 1h }]\n`

test("a file is written whole, with its mode, and nothing is left beside it", (t) => {
  const { root } = project(t, {})
  const file = join(root, "deep/er/a.json")
  assert.equal(writeSafely(file, "one", { mode: 0o600 }), true)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(writeSafely(file, "two", { replace: false }), false)
  assert.equal(readFileSync(file, "utf8"), "one")
  writeTogether(() => { for (const n of [1, 2, 3]) writeSafely(file, String(n)) })
  assert.equal(readFileSync(file, "utf8"), "3")
  assert.throws(() => writeTogether(() => { throw new Error("stop") }), /stop/)
  assert.deepEqual(readdirSync(join(root, "deep/er")), ["a.json"])
})

test("a state file that can not be read is set aside and named until a person has seen it", async (t) => {
  const p = cliProject(t, { f: HOURLY })
  mkdirSync(join(p.root, ".flows/state"), { recursive: true })
  writeFileSync(join(p.root, ".flows/state/triggers.json"), "")
  assert.deepEqual(stateFile(p.root, "triggers.json", { a: 1 }).data, { a: 1 })
  assert.deepEqual(afterStop(p.root).lost!.map((one) => one.file), ["triggers.json"])
  assert.match(p.cli(["needs"]).out, /state\/triggers\.json could not be read .*schedules count from the restart/)
  assert.match(p.cli(["status"]).out, /triggers\.json could not be read/)
  assert.equal(p.cli(["needs", "--leave", "triggers.json"]).code, 0)
  assert.match(p.cli(["needs"]).out, /nothing waits for you/)
  // One that was never there is a first start.
  assert.deepEqual(stateFile(p.root, "watch.json", { b: 2 }).data, { b: 2 })
  assert.deepEqual(afterStop(p.root).lost, [])
})

test("a scheduled start that was written down and not made is made at the next start, once", async (t) => {
  const p = project(t, { f: HOURLY })
  const file = join(p.root, ".flows/state/triggers.json")
  const state = () => JSON.parse(readFileSync(file, "utf8")) as Record<string, Fired>
  const { loadFlows, loadConfig } = await import("../../../src/flow/def/index.ts")
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  const at = Date.now() - 2 * 3_600_000
  const first = new Triggers(p.root, () => {})
  const never = async () => ({ ok: false as const, error: "closed", message: "closed" })
  await first.tick(flows, new Date(at), never)
  await first.tick(flows, new Date(at + 3_600_000), never)
  const [key] = Object.keys(state())
  const due = state()[key!]!
  assert.equal(due.due, true)
  const host = await p.host()
  await until(() => p.runs("f").length)
  assert.equal(p.runs("f")[0]!.id, due.run)
  await until(() => state()[key!]!.due === undefined)
  await host.close()
  // The run was made, and the host died before it noted that.
  writeFileSync(file, JSON.stringify({ [key!]: { ...state()[key!], last: new Date().toISOString(), due: true } }))
  await p.host()
  await settle()
  assert.equal(p.runs("f").filter((one) => one.id === due.run).length, 1)
  assert.equal(state()[key!]!.due, undefined)
})

test("a run whose journal is damaged is named with what mends it, and told of once", async (t) => {
  const heard = "require('fs').appendFileSync('heard.ndjson', require('fs').readFileSync(0, 'utf8') + '\\n')"
  const p = project(t, { ask: "version: 1\nnodes:\n  ask: { type: human, prompt: Go?, options: [yes, no] }\n" }, `${CONFIG}notify: [{ on: [needs], command: ${JSON.stringify([process.execPath, "-e", heard])} }]\n`)
  const first = await p.host()
  const { id } = await run(first, "ask")
  await until(() => existsSync(join(p.root, "heard.ndjson")))
  await first.close()
  const journal = join(p.root, ".flows/runs", id, "events.ndjson")
  const lines = readFileSync(journal, "utf8").split("\n")
  lines[1] = lines[1]!.replace('"seq":2', '"seq":9')
  writeFileSync(journal, lines.join("\n"))
  await p.host()
  assert.equal(listRuns(p.root).length, 0)
  assert.deepEqual(afterStop(p.root).damaged!.map((one) => [one.run, one.flow]), [[id, "ask"]])
  assert.match(p.logs.join("\n"), new RegExp(`${id} is not carried on.*openflow repair ${id}`))
  const told = () => readFileSync(join(p.root, "heard.ndjson"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, string>)
  await until(() => told().some((one) => one.reason === "damaged"))
  await settle()
  assert.deepEqual(told().filter((one) => one.reason === "damaged").map((one) => [one.run, one.flow, one.hint]), [[id, "ask", `openflow repair ${id}`]])
  assert.ok(p.logs.filter((line) => line.startsWith(`run ${id}:`)).length <= 2, "it does not fill the log")
})
