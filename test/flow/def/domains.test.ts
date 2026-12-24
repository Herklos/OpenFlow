import assert from "node:assert/strict"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadDomains, loadFlows, parseDomain, parseFlow } from "../../../src/flow/def/index.ts"
import type { Screen } from "../../../src/flow/types.ts"
import { project } from "../run/helpers.ts"
import { repo } from "../templates/helpers.ts"

const WORK = `version: 1
inputs: { topic: { type: string } }
nodes:
  draft: { type: agent, provider: fake, prompt: go }
  ask: { type: human, prompt: ok }
edges: [ draft -> ask ]
`

function loaded() {
  const p = project({ work: WORK })
  return { p, flows: loadFlows(p.root, loadConfig(p.root).config) }
}

const errors = (problems: { severity: string; path: string; message: string }[]) => problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`)

test("a domain without screens has board, graph, needs and connectors", () => {
  const { flows } = loaded()
  const domain = parseDomain("version: 1\ntitle: T\ncolor: '#aabbcc'\nflows: [work]\n", "team", flows)
  assert.deepEqual(domain.problems, [])
  assert.deepEqual(domain.def!.screens.map((s) => [s.id, s.type]), [["board", "board"], ["graph", "graph"], ["needs", "needs"], ["connectors", "connectors"]])
})

test("unknown flows, keys and screen mistakes are errors with hints", () => {
  const { flows } = loaded()
  const domain = parseDomain(`version: 1
titel: T
color: "url(x)"
flows: [work, nope]
screens:
  - { type: bord }
  - { type: board, colums: [], columns: [ { id: other }, { id: a, status: [done], when: "item.x", nodes: [ghost] } ] }
  - { type: table, id: board, columns: [ { title: A, value: "a +" } ] }
  - { type: metrics, days: 0, flows: [elsewhere] }
  - { type: graph, flow: nope }
`, "team", flows)
  const found = errors(domain.problems).join("\n")
  for (const part of ['unknown key "titel", did you mean "title"?', 'unknown flow "nope"', 'unknown key "colums", did you mean "columns"?', "color",
    "screens.0.type", '"other" is the column', 'unknown status "done"', 'unknown name "item"', "screens.2.columns.0.value", 'duplicate screen id "board"',
    "screens.3.days", '"elsewhere" is not a flow', 'screens.4.flow: unknown flow "nope"']) assert.ok(found.includes(part), `${part}\n${found}`)
  assert.ok(domain.problems.some((x) => x.severity === "warning" && x.message.includes('"ghost"')))
  assert.equal(domain.def, undefined)
})

test("a flow takes screens and checks them against its own nodes and inputs", () => {
  const { p } = loaded()
  const ctx = { root: p.root, config: loadConfig(p.root).config }
  const good = parseFlow(`${WORK}screens:\n  - { type: board, columns: [ { id: a, nodes: [draft], when: "inputs.topic == 'x'" } ] }\n  - { type: timeline }\n`, "work", ctx)
  assert.deepEqual(good.problems, [])
  assert.equal((good.def!.screens![1] as Screen & { type: "timeline" }).days, 7)
  const bad = parseFlow(`${WORK}screens:\n  - { type: board, flows: [work], columns: [ { id: a, nodes: [ghost], when: "inputs.nope" } ] }\n`, "work", ctx)
  assert.deepEqual(errors(bad.problems).map((e) => e.split(":")[0]), ["screens.0.flows", "screens.0.columns.0.nodes", "screens.0.columns.0.when"])
  assert.equal(parseFlow(WORK, "work", ctx).def!.screens, undefined)
})

test("domain files that lead outside the project are refused", () => {
  const { p, flows } = loaded()
  writeFileSync(join(p.base, "outside.yaml"), "version: 1\ntitle: secret\nflows: [work]\n")
  mkdirSync(join(p.root, ".flows/domains"))
  symlinkSync(join(p.base, "outside.yaml"), join(p.root, ".flows/domains/leak.yaml"))
  const [domain] = loadDomains(p.root, flows)
  assert.equal(domain!.def, undefined)
  assert.match(domain!.problems[0]!.message, /outside/)
})

test("the template domains load clean and name every template flow", () => {
  const t = repo()
  const flows = loadFlows(t.root, loadConfig(t.root).config)
  const domains = loadDomains(t.root, flows)
  assert.deepEqual(domains.map((d) => d.name), ["engineering", "operations", "product", "projects"])
  for (const domain of domains) assert.deepEqual(domain.problems, [], domain.name)
  const grouped = new Set(domains.flatMap((d) => d.def!.flows))
  assert.deepEqual(flows.filter((f) => !grouped.has(f.name)).map((f) => f.name), [])
})
