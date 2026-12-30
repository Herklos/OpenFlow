import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { roleRows } from "../../../src/flow/roles/list.ts"
import { project, send, start } from "../run/helpers.ts"

const FLOW = `
version: 1
nodes:
  write: { type: agent, provider: fake, role: editor, prompt: "Write it", system: "About {{ run.flow }}." }
  ask: { type: human, prompt: ok? }
  check: { type: agent, provider: fake, role: editor, model: own/model, access: write, prompt: "Check it" }
edges: [ write -> ask, ask -> check ]
`
const BASE = "---\ntitle: Writer\nmodel: fast\nfallback_models: [spare/model]\naccess: read\nenv: { A: base, B: base }\n---\nWrite {{ plainly }}.\n"
const EDITOR = "---\nextends: writer\nenv: { B: editor }\n---\nCut what is not needed.\n"
const CONFIG = "models: { fast: [acme/quick, acme/slow] }\n"

function roles() {
  const p = project({ f: FLOW }, CONFIG)
  p.write(".flows/roles/writer.md", BASE)
  p.write(".flows/roles/editor.md", EDITOR)
  // `access: read` compares the checkout before and after.
  p.write(".gitignore", ".flows/runs/\n")
  execFileSync("git", ["init", "-q"], { cwd: p.root })
  return p
}

test("a role fills the node, the node wins, and the run keeps what the role said", async () => {
  const p = roles()
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const first = p.fake.calls[0]!
  assert.equal(first.model, "acme/quick")
  assert.equal(first.readonly, true)
  assert.equal(first.env.A, "base")
  assert.equal(first.env.B, "editor")
  assert.equal(first.system, "Write {{ plainly }}.\n\nCut what is not needed.\n\nAbout f.")
  // What the model was told is all in one file, the role included.
  const kept = readFileSync(join(p.root, ".flows/runs", id, "nodes/write/1/prompt.md"), "utf8")
  assert.ok(kept.startsWith(`## System\n\n${first.system}\n\n## Prompt\n\nWrite it`), kept)
  const node = engine.get(id)!.def.nodes.find((n) => n.id === "write")!
  assert.ok(node.type === "agent")
  assert.deepEqual(node.fallback_models, ["acme/slow", "spare/model"])

  rmSync(join(p.root, ".flows", "roles", "editor.md"))
  await send(engine, { type: "decide", run: id, node: "ask", choice: "approve" })
  await engine.idle(id)
  assert.equal(engine.get(id)!.status, "succeeded")
  const second = p.fake.calls[1]!
  assert.equal(second.model, "own/model")
  assert.equal(second.readonly, undefined)
  assert.equal(second.system, "Write {{ plainly }}.\n\nCut what is not needed.")
  const pinned = engine.get(id)!.def.nodes.find((n) => n.id === "check")!
  assert.deepEqual(pinned.type === "agent" && pinned.fallback_models, [])
})

test("unknown roles, circles and what a role names are told", () => {
  const p = roles()
  const errors = () => loadFlow(p.root, loadConfig(p.root).config, "f")!.problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`)
  assert.deepEqual(errors(), [])
  p.write(".flows/flows/f.yaml", FLOW.replaceAll("role: editor", "role: editr"))
  assert.match(errors()[0]!, /nodes\.write\.role: unknown role "editr", did you mean "editor"/)
  p.write(".flows/flows/f.yaml", FLOW)
  p.write(".flows/roles/writer.md", "---\nextends: editor\n---\n")
  assert.match(errors().join("\n"), /circle: editor -> writer -> editor/)
  p.write(".flows/roles/writer.md", "---\nconnections: [nowhere]\nskills: [gone]\ncolour: red\n---\n")
  const said = errors().join("\n")
  assert.match(said, /unknown connection "nowhere"/)
  assert.match(said, /unknown skill "gone"/)
  assert.match(said, /colour/)
})

test("the list says which flows use each role", () => {
  const p = roles()
  const rows = roleRows(p.root).map((one) => one.row)
  assert.deepEqual(rows.map((r) => [r.name, r.title, r.model, r.used_by.length]), [["editor", "Writer", "fast", 2], ["writer", "Writer", "fast", 0]])
})
