import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { staleWarning } from "../../../src/stamp.ts"

test("a generated file newer than dist is not a stale build", (t) => {
  const root = mkdtempSync(join(tmpdir(), "openflow-stale-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, "src/web"), { recursive: true })
  mkdirSync(join(root, "dist"))
  const write = (path: string, seconds: number) => {
    writeFileSync(join(root, path), "")
    utimesSync(join(root, path), seconds, seconds)
  }
  write("src/a.ts", 1000)
  write("dist/cli.js", 2000)
  write("src/web/generated.ts", 3000)
  assert.equal(staleWarning(root), undefined)
  write("src/a.ts", 3000)
  assert.match(staleWarning(root)!, /older than src/)
})
