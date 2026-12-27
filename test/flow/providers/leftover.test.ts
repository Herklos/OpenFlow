import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { noteServer, stopLeftovers } from "../../../src/flow/providers/leftover.ts"

test("a server whose host was killed is stopped, one with a living host and a reused process number are left", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "openflow-"))
  const start = (...args: string[]) => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "x", ...args], { detached: true, stdio: "ignore" })
  const left = start("serve", "--hostname", "127.0.0.1", "--port", "4101")
  const kept = start("serve", "--hostname", "127.0.0.1", "--port", "4102")
  const other = start("something", "else")
  t.after(() => { for (const c of [left, kept, other]) c.kill("SIGKILL"); rmSync(root, { recursive: true, force: true }) })
  const dead = spawnSync(process.execPath, ["-e", ""]).pid
  const dir = join(root, ".flows/state/serve")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "a.json"), JSON.stringify({ pid: left.pid, port: 4101, owner: dead }))
  writeFileSync(join(dir, "b.json"), JSON.stringify({ pid: other.pid, port: 4103, owner: dead }))
  writeFileSync(join(dir, "c.json"), "{")
  const forget = noteServer(root, kept.pid, 4102)
  const gone = new Promise((resolve) => left.once("exit", resolve))
  await new Promise((resolve) => setTimeout(resolve, 200))
  const lines: string[] = []
  stopLeftovers(root, (line) => lines.push(line))
  await gone
  assert.equal(lines.length, 1)
  assert.ok(kept.exitCode === null && kept.signalCode === null && other.signalCode === null)
  assert.deepEqual(readdirSync(dir), [`${kept.pid}.json`])
  forget()
  assert.ok(!existsSync(join(dir, `${kept.pid}.json`)))
})
