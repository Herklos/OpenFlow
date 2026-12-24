import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { project } from "../run/helpers.ts"

const CONFIG = `version: 1
providers:
  o: { type: opencode }
  bare: { type: command, command: [some-cli], prompt: stdin, result: text }
  ready: { type: command, command: [some-cli, --mcp-config, "{mcp_config}"], prompt: stdin, result: text }
connections:
  notes: { type: mcp, command: [some-server] }
  empty: { type: http, base_url: "https://api.example.com" }
  desk:
    type: http
    base_url: https://api.example.com
    tools:
      - { name: search, path: /search, arguments: { q: { required: true } } }
      - { name: broken, method: FETCH, path: "/t/{id}" }
`

test("connections: of an agent node is checked before anything runs", () => {
  const node = (provider: string, grants: string) => `{ type: agent, provider: ${provider}, prompt: go, connections: ${grants} }`
  const made = project({
    good: `version: 1\nnodes:\n  a: ${node("o", "[notes, { name: desk, tools: [sear*], write: ask }]")}\n  b: ${node("ready", "[notes]")}\n`,
    bad: `version: 1\nnodes:\n  a: ${node("bare", "[notes]")}\n  b: ${node("o", "[nots]")}\n  c: ${node("o", "[empty]")}\n  d: ${node("o", "[{ name: desk, tools: [delete] }]")}\n  e: ${node("o", "[notes, notes]")}\n  f: ${node("o", "[{ name: notes, write: yes }]")}\n`,
  })
  made.write(".flows/config.yaml", CONFIG)
  const config = loadConfig(made.root)
  assert.deepEqual(config.problems.map((p) => p.path), ["connections.desk.tools.1.method", "connections.desk.tools.1.path"])
  const flows = Object.fromEntries(loadFlows(made.root, config.config).map((f) => [f.name, f]))
  const errors = (name: string) => flows[name]!.problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`).join("\n")
  assert.equal(errors("good"), "")
  const bad = errors("bad")
  assert.match(bad, /a\.connections: provider "bare" cannot be given tools: add an argument with \{mcp_config\}/)
  assert.match(bad, /unknown connection "nots".*notes/)
  assert.match(bad, /"empty" declares no tools/)
  assert.match(bad, /"desk" has no tool "delete"/)
  assert.match(bad, /names a connection twice/)
  assert.match(bad, /f\.connections\[0\]\.write/)
})
