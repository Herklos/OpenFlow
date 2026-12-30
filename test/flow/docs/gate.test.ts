// `openflow run gate`, the flow this repository checks itself with: it covers every folder of test/flow.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"

const ROOT = join(import.meta.dirname, "../../..")
const gate = parse(readFileSync(join(ROOT, ".flows/flows/gate.yaml"), "utf8"))
const folders = (parts: unknown) => spawnSync("sh", ["-c", gate.nodes.folders.run], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PARTS: JSON.stringify(parts) } })

test("without parts, gate runs every folder that holds tests", () => {
  const there = readdirSync(join(ROOT, "test/flow"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  const holding = there.filter((name) => (readdirSync(join(ROOT, "test/flow", name), { recursive: true }) as string[]).some((file) => file.endsWith(".test.ts")))
  assert.deepEqual(JSON.parse(folders(gate.inputs.parts.default).stdout), holding.sort())
})

test("named parts run alone, and one that does not exist is refused", () => {
  assert.deepEqual(JSON.parse(folders(["people", "files"]).stdout), ["people", "files"])
  const wrong = folders(["files", "poeple"])
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /no tests in test\/flow\/poeple; there are: app, /)
})
