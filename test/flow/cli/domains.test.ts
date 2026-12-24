import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { ASK, MAIN, project } from "./helpers.ts"

const DOMAIN = `version: 1
title: Team
flows: [ask]
screens:
  - { id: work, type: board, columns: [ { id: you, title: Needs you, status: [waiting] }, { id: done, status: [succeeded] } ] }
`

test("domains, domain, board and validate", (t) => {
  const p = project(t, { ask: ASK })
  assert.match(p.cli(["domains"]).out, /no domains/)
  assert.match(p.cli(["board"]).out, /no runs/)
  p.write(".flows/domains/team.yaml", DOMAIN)
  assert.equal(p.cli(["run", "ask"]).code, 3)

  assert.match(p.cli(["domains"]).out, /team +1 run, 1 need you +Team\n +ask/)
  assert.match(p.cli(["domain", "team"]).out, /screens: work \(board\)\nflows:\n +ask +1 run/)
  const board = p.cli(["board", "team"], { COLUMNS: "120" })
  assert.equal(board.code, 0, board.err)
  assert.match(board.out, /NEEDS YOU \(1\)\n-+\n! ask\nask \d/)
  assert.match(board.out, /empty: Done/)
  assert.match(p.cli(["board", "ask"], { COLUMNS: "20" }).out, /NEEDS YOU \(1\)\n  ! ask/)
  assert.equal(JSON.parse(p.cli(["board", "--json"]).out).type, "board")
  assert.match(p.cli(["board", "nope"]).err, /no domain or flow nope/)
  assert.match(p.cli(["domain", "nope"]).err, /no domain nope/)

  assert.match(p.cli(["validate"]).out, /domain team: ok/)
  p.write(".flows/domains/team.yaml", "version: 1\nflows: [gone]\n")
  const bad = p.cli(["validate", "team"])
  assert.equal(bad.code, 1)
  assert.match(bad.out, /\.flows\/domains\/team\.yaml: error: flows\.0: unknown flow "gone"/)
  assert.equal(p.cli(["validate", "ask"]).code, 0)
})

test("init copies the domains, and with --template only those that are complete", (t) => {
  const base = mkdtempSync(join(tmpdir(), "openflow-dom-"))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const cli = (args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { cwd: base, encoding: "utf8", timeout: 30_000 })
  const domains = (dir: string) => { try { return readdirSync(join(base, dir, ".flows/domains")).sort() } catch { return [] } }
  assert.equal(cli(["init", "all"]).status, 0)
  assert.deepEqual(domains("all"), ["engineering.yaml", "operations.yaml", "product.yaml", "projects.yaml"])
  for (const [dir, flow, kept] of [["a", "hello", []], ["b", "product-discovery", ["product.yaml"]]] as const) {
    assert.equal(cli(["init", dir, "--template", flow]).status, 0)
    assert.deepEqual(domains(dir), kept)
    const checked = spawnSync(process.execPath, [MAIN, "validate"], { cwd: join(base, dir), encoding: "utf8", timeout: 30_000 })
    assert.equal(checked.status, 0, checked.stdout)
  }
})
