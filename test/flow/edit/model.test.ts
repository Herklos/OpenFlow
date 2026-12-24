import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, cpSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, parseFlow } from "../../../src/flow/def/index.ts"
import { read } from "../../../apps/openflow/src/edit/model/doc.ts"
import { edgesOf, removeEdge, setEdge } from "../../../apps/openflow/src/edit/model/edges.ts"
import { renameKey, setField, setPosition, tidy } from "../../../apps/openflow/src/edit/model/fields.ts"
import { modelOf } from "../../../apps/openflow/src/edit/model/graph.ts"
import { newFlow } from "../../../apps/openflow/src/edit/model/kinds.ts"
import { addAfter, addNode, connect, deleteNode, insertOnEdge, renameNode } from "../../../apps/openflow/src/edit/model/nodes.ts"

const repo = join(import.meta.dirname, "../../..")
const templates = join(repo, "templates/flows")
const root = mkdtempSync(join(tmpdir(), "flow-edit-"))
mkdirSync(join(root, ".flows"), { recursive: true })
cpSync(templates, join(root, ".flows"), { recursive: true })
const config = loadConfig(root).config
const flowNames = readdirSync(join(templates, "flows")).map((f) => f.slice(0, -5))
const parse = (source: string, name = "x") => parseFlow(source, name, { root, config, flowNames })
const errors = (source: string, name = "x") => parse(source, name).problems.filter((p) => p.severity === "error")
const all = readdirSync(join(templates, "flows")).map((file) => ({ name: file.slice(0, -5), source: readFileSync(join(templates, "flows", file), "utf8") }))

/** Lines of `before` that are no longer there, and lines of `after` that are new. */
function changed(before: string, after: string): { gone: string[]; made: string[] } {
  const count = (lines: string[]) => lines.reduce((map, line) => map.set(line, (map.get(line) ?? 0) + 1), new Map<string, number>())
  const minus = (a: string, b: string) => {
    const left = count(b.split("\n"))
    return a.split("\n").filter((line) => { const n = left.get(line) ?? 0; left.set(line, n - 1); return n <= 0 })
  }
  return { gone: minus(before, after), made: minus(after, before) }
}

test("every template survives an edit that is undone by hand byte for byte", () => {
  for (const { name, source } of all) {
    const titled = setField(source, { kind: "flow" }, ["title"], "Another title")
    const diff = changed(source, titled)
    assert.equal(diff.made.length, 1, `${name}: ${JSON.stringify(diff)}`)
    assert.ok(diff.gone.length <= 1, `${name}: ${JSON.stringify(diff)}`)
    const id = modelOf(source, name)!.nodes[0]!.id
    const placed = setPosition(source, id, 10, 20)
    assert.equal(tidy(placed), source, `${name}: tidy after a move`)
    assert.equal(changed(source, placed).gone.length <= 1, true, `${name}: ${JSON.stringify(changed(source, placed))}`)
  }
})

test("every template: rename each step there and back, and it still parses", () => {
  for (const { name, source } of all) {
    for (const node of modelOf(source, name)!.nodes) {
      const renamed = renameNode(source, node.id, "zz-renamed")
      // Prompt files are separate files: the editor does not rewrite them.
      const own = errors(renamed, name).filter((p) => !/^nodes\.[^.]+\.prompt$/.test(p.path) || !source.includes("prompt_file:"))
      assert.deepEqual(own, [], `${name}: rename ${node.id}`)
      assert.equal(renameNode(renamed, "zz-renamed", node.id), source, `${name}: rename ${node.id} back`)
    }
  }
})

test("every template: add, insert, connect and delete keep the flow readable and other lines unchanged", () => {
  for (const { name, source } of all) {
    const model = modelOf(source, name)!
    const added = addAfter(source, model.nodes[0]!.id, "wait")
    assert.deepEqual(errors(added.source, name), [], `${name}: add`)
    assert.deepEqual(changed(source, added.source).gone.filter((line) => !/^edges:/.test(line)), [], `${name}: add removed lines`)
    for (const edge of model.def.edges) {
      const inserted = insertOnEdge(source, edge.id, "wait")
      assert.deepEqual(errors(inserted.source, name), [], `${name}: insert on ${edge.id}`)
      assert.ok(changed(source, inserted.source).gone.length <= 1, `${name}: insert on ${edge.id} ${JSON.stringify(changed(source, inserted.source))}`)
      const removed = removeEdge(source, edge.id)
      assert.equal(edgesOf(removed).length, model.def.edges.length - 1, `${name}: remove ${edge.id}`)
    }
    for (const node of model.nodes) {
      for (const join of [true, false]) {
        const next = deleteNode(source, node.id, join)
        assert.ok(!modelOf(next, name)!.nodes.some((n) => n.id === node.id))
        assert.ok(!edgesOf(next).some((e) => e.from === node.id || e.to === node.id), `${name}: delete ${node.id}`)
      }
    }
  }
})

test("a chain is split only where one of its links changes", () => {
  const source = "version: 1\nnodes:\n  a: { type: wait, duration: 1s }\n  b: { type: wait, duration: 1s }\n  c: { type: wait, duration: 1s }\n  d: { type: wait, duration: 1s }\nedges:\n  # the main line\n  - a -> b -> c -> d # in order\n"
  const next = setEdge(source, "b->c", "on", "always")
  assert.match(next, /# the main line\n {2}- a -> b\n {2}- \{ from: b, to: c, on: always \}\n {2}- c -> d # in order\n/)
  assert.match(insertOnEdge(source, "b->c", "set").source, /a -> b -> values -> c -> d # in order/)
  assert.match(deleteNode(source, "b", true), /- a -> c -> d # in order/)
  assert.deepEqual(edgesOf(deleteNode(source, "b", false)).map((e) => e.id), ["c->d"])
})

test("connecting backwards makes a loop with a limit", () => {
  let text = newFlow("demo")
  const a = addNode(text, "agent")
  const b = addNode(a.source, "script")
  text = connect(b.source, a.id, b.id).source
  const back = connect(text, b.id, a.id)
  assert.equal(back.loop, true)
  assert.match(back.source, /\{ from: script, to: agent, loop: \{ max: 3 \} \}/)
  assert.equal(connect(back.source, b.id, a.id).source, back.source)
  assert.equal(connect(text, a.id, a.id).loop, true)
  assert.match(setEdge(back.source, back.edge, "max", 5), /max: 5/)
})

test("a flow built from nothing is valid", () => {
  let text = newFlow("demo")
  const agent = addNode(text, "agent")
  const script = addAfter(agent.source, agent.id, "script")
  const person = addAfter(script.source, script.id, "human")
  const set = addAfter(person.source, person.id, "set")
  const wait = addAfter(set.source, set.id, "wait")
  text = setField(wait.source, { kind: "node", id: agent.id }, ["provider"], "mock")
  assert.deepEqual(errors(text), [])
  assert.match(text, /^version: 1\ntitle: "Demo"\nnodes:\n {2}agent:\n {4}type: agent\n/)
  const sub = addNode(text, "flow")
  assert.deepEqual(errors(sub.source).map((p) => p.path), ["nodes.subflow.flow"])
  assert.deepEqual(errors(setField(sub.source, { kind: "node", id: sub.id }, ["flow"], "hello")), [])
})

test("renaming follows references in templates, expressions and rules, not in plain words", () => {
  const source = `version: 1
nodes:
  build: { type: agent, isolation: worktree, prompt: "nodes.build {{ nodes.build.output.text + 'nodes.build' }}" }
  check: { type: script, worktree_of: build, run: "echo {{ nodes['build'].status }}" }
  review: { type: agent, independent_of: [build], prompt: hi, for_each: nodes.build.output.files }
edges:
  - build -> check
  - { from: check, to: review, when: "nodes.build.status == 'succeeded' && nodes.build-x.status" }
outputs: { a: nodes.build.output, b: "{{ nodes.build.output }}" }
`
  const next = renameNode(source, "build", "make")
  assert.match(next, /prompt: "nodes.build \{\{ nodes.make.output.text \+ 'nodes.build' \}\}"/)
  assert.match(next, /worktree_of: make, run: "echo \{\{ nodes\['make'\].status \}\}"/)
  assert.match(next, /independent_of: \[ ?make ?\], prompt: hi, for_each: nodes.make.output.files/)
  assert.match(next, /make -> check/)
  assert.match(next, /nodes.make.status == 'succeeded' && nodes.build-x.status/)
  assert.match(next, /a: nodes.make.output, b: "\{\{ nodes.make.output \}\}"/)
  assert.throws(() => renameNode(source, "build", "check"), /already/)
})

test("both forms of nodes, defaults and prompt files", () => {
  const source = "version: 1\ndefaults:\n  agent: { provider: mock }\nnodes:\n  - id: a\n    type: agent\n    prompt_file: review.md # shared\nedges: []\n"
  const added = addAfter(source, "a", "human")
  assert.match(added.source, /- id: ask\n {4}type: human/)
  assert.deepEqual(edgesOf(added.source).map((e) => e.id), ["a->ask"])
  assert.match(renameNode(added.source, "a", "first"), /- id: first\n/)
  assert.match(added.source, /prompt_file: review.md # shared/)
  assert.equal(modelOf(source, "x")!.nodes[0]!.effective.provider, "mock")
  assert.match(deleteNode(added.source, "a", false), /nodes:\n {2}- id: ask/)
})

test("fields: shorthands, block strings, comments and clearing", () => {
  const source = "version: 1\nnodes:\n  a:\n    type: agent # who\n    prompt: |\n      one\n      two\n    retry: 2\n    for_each: inputs.files\nedges: []\n"
  const target = { kind: "node" as const, id: "a" }
  assert.match(setField(source, target, ["prompt"], "one\nthree\n"), /prompt: \|\n {6}one\n {6}three\n {4}retry: 2/)
  assert.match(setField(source, target, ["retry", "delay"], "5s"), /retry:\n {6}max: 2\n {6}delay: 5s/)
  assert.match(setField(source, target, ["for_each", "max_parallel"], 2), /items: inputs.files\n {6}max_parallel: 2/)
  assert.equal(setField(setField(source, target, ["model"], "openai/x"), target, ["model"], undefined), source)
  assert.equal(setField(setField(source, target, ["env", "A"], "1"), target, ["env", "A"], undefined), source)
  assert.match(setField(source, target, ["skills"], ["build"]), /skills: \[ ?build ?\]/)
  assert.match(setField(source, target, ["type"], "agent"), /type: agent # who/)
  assert.equal((read(renameKey(setField(source, target, ["env", "A"], "1"), target, ["env"], "A", "B"))!.nodes as any).a.env.B, "1")
})

test("positions survive and tidy removes them all", () => {
  const moved = setPosition(all.find((f) => f.name === "hello")!.source, "greeting", 40.4, 8)
  assert.match(moved, /ui: \{ x: 40, y: 8 \}/)
  writeFileSync(join(root, "moved.yaml"), moved)
  assert.ok(!tidy(moved).includes("ui:"))
})

test("a file that writes tight lists keeps them tight, and a wait shows its time", () => {
  const source = "version: 1\nnodes:\n  a: { type: wait, duration: 5m }\n  b: { type: wait, duration: 1s }\n  c: { type: wait, duration: 1s }\nedges: [a -> b -> c]\n"
  assert.match(deleteNode(source, "b", true), /edges: \[a -> c\]\n/)
  assert.equal((modelOf(source, "x")!.def.nodes[0] as { duration_ms: number }).duration_ms, 300_000)
})
