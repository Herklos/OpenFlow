// Backup and restore leave out secrets and never write over runs unasked; repair keeps what it cuts.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { gunzipSync, gzipSync } from "node:zlib"
import { readRun, verifyRun } from "../../../src/flow/run/index.ts"
import { journalPath } from "../../../src/flow/run/journal.ts"
import { unpack } from "../../../src/flow/ops/archive.ts"
import { ASK, MAIN, project, SLOW } from "../cli/helpers.ts"

test("backup, restore into an empty folder, and refusals", (t) => {
  const p = project(t, { ask: ASK })
  p.write(".flows/secrets.env", "TOKEN=very-secret-value\n")
  assert.equal(p.cli(["run", "ask"]).code, 3)
  const made = p.cli(["backup", "b.gz"])
  assert.equal(made.code, 0, made.err)
  assert.match(made.out, /left out: \.flows\/secrets\.env/)
  const file = join(p.root, "b.gz")
  const archive = unpack(readFileSync(file))
  assert.ok(!archive.entries.some((e) => e.path.includes("secrets") || e.data.includes("very-secret-value")))

  const refused = p.cli(["restore", "b.gz"])
  assert.equal(refused.code, 1)
  assert.match(refused.err, /has 1 run/)
  assert.equal(p.cli(["restore", "b.gz", "--force"]).code, 0)

  const empty = mkdtempSync(join(tmpdir(), "openflow-restore-"))
  t.after(() => rmSync(empty, { recursive: true, force: true }))
  writeFileSync(join(empty, "b.gz"), readFileSync(file))
  const there = spawnSync(process.execPath, [MAIN, "restore", "b.gz"], { cwd: empty, encoding: "utf8" })
  assert.equal(there.status, 0, there.stderr)
  const [id] = readdirSync(join(empty, ".flows", "runs"))
  assert.ok(verifyRun(empty, id!).ok)
  assert.equal(readRun(empty, id!)!.status, "waiting")
  assert.ok(!existsSync(join(empty, ".flows", "secrets.env")))

  // A changed line, a path outside .flows/ and a cut file are all refused.
  const lines = gunzipSync(readFileSync(file)).toString().trim().split("\n")
  const out = JSON.parse(lines[1]!)
  const bad = (change: string[]) => () => unpack(gzipSync(change.join("\n")))
  assert.throws(bad([lines[0]!, JSON.stringify({ ...out, path: ".flows/../x" }), ...lines.slice(2)]), /holds the path/)
  assert.throws(bad([lines[0]!, JSON.stringify({ ...out, data: "aGk=" }), ...lines.slice(2)]), /hash/)
  assert.throws(bad(lines.slice(0, -1)), /end is missing/)
})

test("restore and repair never work under a running host", async (t) => {
  const p = project(t, { ask: ASK })
  assert.equal(p.cli(["run", "ask"]).code, 3)
  assert.equal(p.cli(["backup", "b.gz"]).code, 0)
  await p.up()
  const forced = p.cli(["restore", "b.gz", "--force"])
  assert.match(forced.err, /a host is running/)
  assert.match(p.cli(["repair", "last"]).err, /a host is running/)
})

test("repair cuts at the last good event, keeps the rest and pauses the run", (t) => {
  const p = project(t, { ask: ASK })
  assert.equal(p.cli(["run", "ask"]).code, 3)
  const [id] = readdirSync(join(p.root, ".flows", "runs"))
  assert.match(p.cli(["repair", id!]).out, /nothing to repair/)
  const path = journalPath(p.root, id!)
  const lines = readFileSync(path, "utf8").trim().split("\n")
  const changed = lines.map((line, i) => (i === 3 ? line.replace('"ts":"2', '"ts":"1') : line))
  writeFileSync(path, `${changed.join("\n")}\n`)
  assert.match(p.cli(["verify"]).out, /line 4.*openflow repair/)
  const done = p.cli(["repair", id!])
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, /after event 3/)
  assert.ok(verifyRun(p.root, id!).ok)
  assert.equal(readRun(p.root, id!)!.status, "paused")
  const cut = readdirSync(join(path, "..")).find((n) => n.startsWith("events.ndjson.cut-"))!
  assert.equal(readFileSync(join(path, "..", cut), "utf8"), `${changed.slice(3).join("\n")}\n`)
  const on = p.cli(["resume", id!])
  assert.equal(on.code, 3, on.out + on.err)
})

test("restore does not mix or overwrite flows of a project unasked; -i is --input", (t) => {
  const p = project(t, { ask: ASK }, [])
  assert.equal(p.cli(["run", "ask", "-i", "who=you", "--detach"]).code, 2)
  assert.equal(p.cli(["backup", "own.gz"]).code, 0)
  const other = project(t, { slow: SLOW }, [])
  const refused = other.cli(["restore", join(p.root, "own.gz")])
  assert.equal(refused.code, 1)
  assert.match(refused.err, /flows of its own \(slow\).*--force/)
  assert.equal(other.cli(["restore", join(p.root, "own.gz"), "--force"]).code, 0)
})
