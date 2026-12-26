import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { forget, register } from "../../../src/flow/connect/mask.ts"
import { pickRequest } from "../../../src/flow/run/proposals/judge.ts"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import type { RunState } from "../../../src/flow/types.ts"
import { project, send, start, until, type Fake } from "../run/helpers.ts"

const CONFIG = "models: { one: acme/one, two: other/two, judge: acme/judge }\n"
const flow = (proposals: string, more = "") => `
version: 1
nodes:
  write:
    type: agent
    provider: fake
    prompt: "Name the thing"
    proposals: ${proposals}
    ${more}
  after: { type: set, values: { said: "{{ nodes.write.output.text }}", all: "{{ nodes.write.proposals }}" } }
edges: [ write -> after ]
`
const JUDGE = "{ count: 3, models: [one, two], judge: { model: judge, prompt: Which one is clearest? } }"
const byModel = (fake: Fake) => (fake.script = (request) => {
  if (!request.prompt.includes("## The proposals")) return `from ${request.model}`
  const two = /### Proposal ([A-H])\n\nfrom other\/two/.exec(request.prompt)![1]
  return JSON.stringify({ pick: two, why: "clearest" })
})
const picked = (run: RunState) => run.nodes.write!.proposals!.find((p) => p.picked)!

test("a judge sees them unnamed, picks one, and its output goes on", async () => {
  const p = project({ f: flow(JUDGE) }, CONFIG)
  byModel(p.fake)
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const run = engine.get(id)!
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  assert.deepEqual(p.fake.calls.map((c) => c.model).sort(), ["acme/judge", "acme/one", "acme/one", "other/two"])
  const shown = p.fake.calls.at(-1)!.prompt
  assert.match(shown, /Which one is clearest[\s\S]*Name the thing[\s\S]*### Proposal A[\s\S]*### Proposal C/)
  assert.doesNotMatch(shown.replace(/from \S+/g, ""), /other\/two|acme/)
  assert.deepEqual(run.nodes.write!.output, { text: "from other/two" })
  assert.equal(picked(run).model, "other/two")
  assert.equal(picked(run).why, "clearest")
  assert.equal(run.nodes.write!.model, "other/two")
  const after = run.nodes.after!.output as { said: string; all: { model: string; picked: boolean }[] }
  assert.equal(after.said, "from other/two")
  assert.equal(after.all.length, 3)
  assert.equal(readEvents(p.root, id).filter((e) => e.type === "attempt_started" && e.data.node === "write").length, 4)
})

test("a restart while the judge is at work does not ask for the proposals again", async () => {
  const p = project({ f: flow(JUDGE) }, CONFIG)
  p.fake.script = (request) => (request.prompt.includes("## The proposals") ? "hang" : `from ${request.model}`)
  let engine = await p.engine()
  const id = await start(engine, "f")
  await until(() => p.fake.held.length)
  const before = engine.get(id)!.nodes.write!.proposals!
  assert.deepEqual(before.map((x) => x.id), ["A", "B", "C"])
  assert.ok(before.every((x) => x.model === undefined && x.output !== undefined))
  await engine.close()
  p.fake.held = []
  engine = await p.engine()
  await until(() => p.fake.held.length)
  assert.equal(p.fake.calls.length, 5)
  p.fake.release("write", JSON.stringify({ pick: "B", why: "so" }))
  await engine.idle(id)
  assert.equal(picked(engine.get(id)!).id, "B")
})

test("a person picks; one that fails is left out; the last one left needs no pick", async () => {
  const p = project({ f: flow("{ count: 3, models: [one, two], pick: person }") }, CONFIG)
  p.fake.script = (request, call) => (request.model === "other/two" ? new Error("no") : `fine ${call}`)
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const need = engine.needs()[0]!
  assert.equal(engine.get(id)!.status, "waiting")
  assert.equal(need.request.options.length, 2)
  assert.doesNotMatch(need.request.prompt, /acme/)
  const choice = need.request.options[1]!.id
  await send(engine, { type: "decide", run: id, node: "write", choice, note: "shorter" })
  await engine.idle(id)
  assert.equal(picked(engine.get(id)!).id, choice)
  assert.equal(picked(engine.get(id)!).why, "shorter")

  const q = project({ f: flow("{ models: [one, two], judge: { prompt: best } }") }, CONFIG)
  q.fake.script = (request) => (request.model === "other/two" ? new Error("no") : "only")
  const second = await q.engine()
  const run = await start(second, "f")
  await second.idle(run)
  assert.equal(second.get(run)!.status, "succeeded")
  assert.equal(q.fake.calls.length, 2)

  const r = project({ f: flow("{ count: 2, pick: person }") }, CONFIG)
  r.fake.script = () => new Error("down")
  const third = await r.engine()
  const failed = await start(third, "f")
  await third.idle(failed)
  assert.match(third.get(failed)!.error!.message, /all 2 proposals failed.*down/)
})

test("first_valid takes the first that passes the check", async () => {
  const p = project({ f: flow('{ count: 3, pick: first_valid, check: "contains(output.text, \'yes\')" }') })
  p.fake.script = (_, call) => (call === 2 ? "yes" : "nope")
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.deepEqual(engine.get(id)!.nodes.write!.output, { text: "yes" })
})

test("with worktrees only the picked branch stays, and a restart keeps what was done", async () => {
  const p = project({ f: flow("{ count: 3, pick: person }", "isolation: worktree").replace("after: {", "look: { type: script, worktree_of: write, run: cat made.txt, sandbox: false }\n  after: {").replace("[ write -> after ]", "[ write -> look, look -> after ]") })
  writeFileSync(join(p.root, ".gitignore"), ".flows/runs/\n")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root, encoding: "utf8" })
  git("init", "-q", "-b", "main")
  git("-c", "user.name=t", "-c", "user.email=t@t.invalid", "commit", "-q", "--allow-empty", "-m", "first")
  p.fake.script = (request) => {
    writeFileSync(join(request.cwd, "made.txt"), request.cwd)
    return "done"
  }
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.match(engine.needs()[0]!.request.prompt, /\+\+\+ b\/made\.txt/)
  const trees = p.fake.calls.map((c) => c.cwd)
  assert.equal(new Set(trees).size, 3)
  await send(engine, { type: "decide", run: id, node: "write", choice: "B" })
  await engine.idle(id)
  const run = engine.get(id)!
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const kept = run.nodes.write!.worktree!
  assert.deepEqual(trees.filter((tree) => existsSync(tree)), [kept.path])
  assert.equal(git("branch", "--list", "flow/*").trim().replace(/^[+*] /, ""), kept.branch)
  assert.equal((run.nodes.look!.output as { stdout: string }).stdout, readFileSync(join(kept.path, "made.txt"), "utf8"))
})

test("what proposals cannot be joined with is told", () => {
  const p = project({ f: flow("{ count: 1 }", "session: continue\n    for_each: \"[1]\"") })
  const said = loadFlow(p.root, loadConfig(p.root).config, "f")!.problems.map((x) => `${x.path}: ${x.message}`).join("\n")
  assert.match(said, /proposals\.pick: is required/)
  assert.match(said, /proposals\.count/)
  assert.match(said, /for_each/)
  assert.match(said, /session: new only/)
})

test("proposals that all say the same are not asked about", async () => {
  for (const pick of ["{ count: 3, pick: person }", "{ count: 3, judge: { prompt: best } }"]) {
    const p = project({ f: flow(pick) }, CONFIG)
    p.fake.script = () => "the same"
    const engine = await p.engine()
    const id = await start(engine, "f")
    await engine.idle(id)
    assert.equal(engine.get(id)!.status, "succeeded")
    assert.equal(p.fake.calls.length, 3)
    assert.equal(picked(engine.get(id)!).id, "A")
    assert.match(picked(engine.get(id)!).why!, /same answer/)
  }
})

test("a person reads the fields of each proposal, not one line of JSON", async () => {
  const p = project({ f: flow("{ count: 2, pick: person }", "output: { type: object, required: [subject, body], properties: { subject: { type: string }, body: { type: string } } }").replace("{{ nodes.write.output.text }}", "{{ nodes.write.output.subject }}") }, CONFIG)
  p.fake.script = (_, call) => JSON.stringify({ subject: `Hello ${call}`, body: "first line\nsecond line" })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.match(engine.needs()[0]!.request.prompt, /### Proposal A\n\nsubject: Hello \d\nbody:\n  first line\n  second line/)
})

test("a secret that the cut of a long proposal would split is not shown in half", () => {
  const secret = "tok-split-9f8e7d6c5b4a3f2e"
  register(secret)
  const text = `${"a".repeat(3990)}${secret}`
  const meta = { order: [0, 1], worktrees: {}, units: { "0": { index: 0, state: "done", output: { text } }, "1": { index: 1, state: "done", output: { text: "b" } } } }
  const node = { id: "w", type: "agent", prompt: "go", proposals: { count: 2, pick: "person" } }
  const { prompt } = pickRequest({ nodes: { w: meta } } as never, node as never, "2026-01-01T00:00:00Z")
  assert.ok(!prompt.includes(secret.slice(0, 8)), prompt.slice(-200))
  forget(secret)
})
