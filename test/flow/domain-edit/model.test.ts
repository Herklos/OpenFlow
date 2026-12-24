import assert from "node:assert/strict"
import { test } from "node:test"
import { addScreen, idOf, move, newDomain, readDomain, remove, renameScreen, SCREENS, screensOf, set, setFlows } from "../../../apps/openflow/src/domain-edit/model.ts"
import { screenRefs, steps } from "../../../apps/openflow/src/domain-edit/refs.ts"
import { loadConfig, loadFlows, parseDomain, parseFlow } from "../../../src/flow/def/index.ts"
import { project } from "../run/helpers.ts"

const WORK = `version: 1
inputs: { topic: { type: string } }
nodes:
  draft: { type: agent, provider: fake, prompt: go }
  ask: { type: human, prompt: ok }
edges: [ draft -> ask ]
`
const FILE = `# our team
version: 1
title: Team # the name
flows: [work, other]
owner: me
screens:
  # what people open first
  - { id: work, type: board, flows: [other] }
  - { id: map, type: graph }
  - id: home
    type: dashboard
    blocks:
      - { screen: work, width: full }
`
const ids = (source: string) => screensOf(readDomain(source)!).map(idOf)

test("a change keeps comments and keys the editor does not know", () => {
  const next = set(FILE, ["title"], "Crew")
  assert.match(next, /# our team/)
  assert.match(next, /title: Crew # the name/)
  assert.match(next, /owner: me/)
  assert.match(next, /# what people open first/)
})

test("screens are added, moved, renamed and removed", () => {
  const added = addScreen(FILE, "graph")
  assert.deepEqual(ids(added), ["work", "map", "home", "graph"])
  assert.deepEqual(ids(move(added, ["screens"], 3, 0)), ["graph", "work", "map", "home"])
  assert.deepEqual(ids(remove(FILE, ["screens"], 1)), ["work", "home"])
  const renamed = renameScreen(FILE, 0, "stages")
  assert.deepEqual(ids(renamed), ["stages", "map", "home"])
  assert.equal((screensOf(readDomain(renamed)!)[2]!.blocks as { screen: string }[])[0]!.screen, "stages")
  assert.equal(renameScreen(FILE, 0, "map"), FILE, "a taken id changes nothing")
})

test("a file without screens gets the default ones written when one is changed", () => {
  const bare = "version: 1\nflows: [work]\n"
  assert.deepEqual(ids(bare), ["board", "graph", "needs", "connectors"])
  assert.deepEqual(ids(remove(bare, ["screens"], 1)), ["board", "needs", "connectors"])
  assert.deepEqual(ids(addScreen(bare, "board")), ["board", "graph", "needs", "connectors", "board-2"])
  assert.equal(set(bare, ["title"], "T").includes("screens"), false)
})

test("a flow that leaves the domain leaves the screens too", () => {
  const next = setFlows(FILE, ["work"])
  assert.deepEqual(readDomain(next)!.flows, ["work"])
  assert.equal(screensOf(readDomain(next)!)[0]!.flows, undefined)
})

test("a new domain and every new screen are files the engine reads", () => {
  const p = project({ work: WORK, other: WORK })
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  const errors = (source: string) => parseDomain(source, "team", flows).problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`)
  const made = newDomain("Support: tier 1", ["work", "other"])
  assert.deepEqual(errors(made), [])
  for (const { type } of SCREENS) {
    const found = errors(addScreen(made, type))
    // These need a value from the person; the editor shows the problem at its field.
    if (type === "documents") assert.ok(found.every((f) => /value/.test(f)), found.join("\n"))
    else if (type === "records" || type === "figures") assert.deepEqual(found.map((f) => f.split(".")[2]), ["kind: is required"])
    else assert.deepEqual(found, [], type)
  }
})

test("expressions are offered inputs and step outputs, subflows included", () => {
  const p = project({ work: WORK })
  const ctx = { root: p.root, config: loadConfig(p.root).config }
  const parent = parseFlow("version: 1\nnodes:\n  call: { type: flow, flow: work }\nedges: []\n", "parent", ctx).def!
  const defs = { parent, work: parseFlow(WORK, "work", ctx).def! }
  const values = screenRefs(["parent"], defs).map((r) => r.value)
  for (const value of ["run.id", "inputs.topic", "nodes.draft.output.text", "nodes.ask.output.choice", "nodes.ask.status"]) assert.ok(values.includes(value), value)
  assert.deepEqual(steps(["parent"], defs), ["call", "draft", "ask"])
})
