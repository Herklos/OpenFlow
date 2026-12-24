// The executors: scripts, agents, worktrees and large outputs.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { nodeDir, readEvents, readRun } from "../../../src/flow/run/index.ts"
import { sandboxUsable } from "../../../src/sandbox.ts"
import { ProviderError } from "../../../src/flow/types.ts"
import { agent, finished, project, start, until } from "./helpers.ts"

test("a script gets its environment, stdin and quoted values, and logs its output", async () => {
  const p = project({
    f: `
version: 1
inputs: { x: { type: string } }
nodes:
  s:
    type: script
    run: 'printf "%s|" {{ inputs.x }}; cat; echo "|$OPENFLOW_NODE|$EXTRA"; cat "$OPENFLOW_INPUTS" >&2'
    stdin: "in {{ run.flow }}"
    env: { EXTRA: "{{ inputs.x }}" }
  j: { type: script, file: j.sh, args: ["{{ inputs.x }}"], output_as: json }
`,
  })
  p.write(".flows/scripts/j.sh", `printf '{"arg":"%s"}' "$1"\n`)
  const e = await p.engine()
  const id = await start(e, "f", { x: "a'b $(no)" })
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const out = run.nodes.s!.output as { stdout: string; stderr: string; exit_code: number }
  assert.equal(out.stdout, "a'b $(no)|in f|s|a'b $(no)\n")
  assert.equal(out.exit_code, 0)
  assert.deepEqual(JSON.parse(out.stderr), { x: "a'b $(no)" })
  assert.deepEqual(run.nodes.j!.output, { arg: "a'b $(no)" })
  assert.match(readFileSync(join(nodeDir(p.root, id, "s", 1), "log.txt"), "utf8"), /\$\(no\)/)
  assert.ok(existsSync(join(nodeDir(p.root, id, "s", 1), "output.json")))
})

test("a timeout kills the whole process group", async () => {
  const p = project({
    f: `
version: 1
nodes:
  s: { type: script, run: "trap '' TERM; (sleep 30; true) & echo $! > child.pid; wait", timeout: 5s, sandbox: false }
`,
    boxed: `
version: 1
nodes:
  s: { type: script, run: "touch up; (sleep 0.15; touch late) & wait", timeout: 5s }
`,
  })
  const e = await p.engine()
  const id = await start(e, "f")
  const file = join(p.root, "child.pid")
  await until(() => existsSync(file) && readFileSync(file, "utf8").endsWith("\n"))
  const pid = Number(readFileSync(file, "utf8"))
  await p.clock.advance(5000)
  assert.equal((await finished(e, id)).error!.code, "timeout")
  await until(() => {
    try { return readFileSync(`/proc/${pid}/stat`, "utf8").includes(") Z ") } catch { return true }
  })
  const boxed = await start(e, "boxed")
  if (!sandboxUsable()) return
  await until(() => existsSync(join(p.root, "up")))
  await p.clock.advance(5000)
  assert.equal((await finished(e, boxed)).error!.code, "timeout")
  await new Promise((r) => setTimeout(r, 190))
  assert.equal(existsSync(join(p.root, "late")), false)
})

test("a sandboxed script cannot write .flows, or is refused", async () => {
  const p = project({
    f: `
version: 1
nodes:
  s: { type: script, run: "echo x > .flows/nope", sandbox: true }
`,
  })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "failed")
  assert.equal(run.error!.code, sandboxUsable() ? "exit_code" : "sandbox_unavailable")
  assert.equal(existsSync(join(p.root, ".flows", "nope")), false)
})

test("a sandboxed script can use an interpreter that is not a shell", async () => {
  if (!sandboxUsable()) return
  const p = project({
    f: `
version: 1
nodes:
  inline: { type: script, shell: node, run: "console.log(process.argv.at(-1))", args: ["it's one"], sandbox: true }
  file: { type: script, shell: node, file: x.mjs, args: [two], sandbox: true }
  sh: { type: script, run: 'echo "$1"', args: [three], sandbox: true }
edges: [inline -> file -> sh]
`,
  })
  mkdirSync(join(p.root, ".flows", "scripts"), { recursive: true })
  writeFileSync(join(p.root, ".flows", "scripts", "x.mjs"), "console.log(process.argv[2])\n")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  assert.deepEqual(["inline", "file", "sh"].map((id) => (run.nodes[id]!.output as { stdout: string }).stdout.trim()), ["it's one", "two", "three"])
})

test("agent output: skills and contract in the prompt, last JSON wins, one repair turn", async () => {
  const schema = "output: { type: object, required: [n], properties: { n: { type: number } } }"
  const p = project({
    f: `
version: 1
nodes:
  a: ${agent(`skills: [s], ${schema}`)}
`,
    g: `
version: 1
nodes:
  a: ${agent(schema)}
`,
  })
  p.write(".flows/skills/s/SKILL.md", "Be careful.")
  p.fake.script = (_, call) => (call === 1 ? "no json here" : 'first {"n": 1} then\n```json\n{"n": 2}\n```')
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.deepEqual(run.nodes.a!.output, { n: 2 })
  assert.match(p.fake.calls[0]!.prompt, /Be careful\.[\s\S]*"required"/)
  assert.equal(p.fake.calls[1]!.session, "s-a")
  assert.equal(p.fake.calls.length, 2)
  p.fake.calls = []
  p.fake.script = () => `{"n": "one"}`
  assert.equal((await finished(e, await start(e, "g"))).error!.code, "invalid_output")
  assert.equal(p.fake.calls.length, 2)
})

test("fallback models after a provider failure, independence by family, session continue", async () => {
  const families = "families: [{ contains: grok, family: xai }, { contains: gpt, family: openai }]\n"
  const flow = (reviewer: string) => `
version: 1
nodes:
  build: ${agent("model: xai/grok, fallback_models: [openai/gpt-1], session: continue")}
  review: ${agent(`model: ${reviewer}, independent_of: build`)}
edges:
  - build -> review
  - { from: review, to: build, when: "nodes.review.visit < 2", loop: { max: 1 } }
`
  const p = project({ good: flow("xai/grok-2"), same: flow("openai/gpt-2"), unknown: flow("acme/x") }, families)
  p.fake.script = (r) => (r.model === "xai/grok" ? new ProviderError("down", "down", "provider") : "ok")
  const e = await p.engine()
  const good = await finished(e, await start(e, "good"))
  assert.equal(good.status, "succeeded", JSON.stringify(good.error))
  assert.equal(good.nodes.build!.model, "openai/gpt-1")
  assert.deepEqual(p.fake.calls.filter((c) => c.node === "build").map((c) => c.session), [undefined, undefined, "s-build", "s-build"])
  for (const name of ["same", "unknown"]) assert.equal((await finished(e, await start(e, name))).error!.code, "same_family", name)
})

test("worktree isolation: one branch per node, reused by visits and worktree_of, never removed", async () => {
  const p = project({
    f: `
version: 1
nodes:
  build: ${agent("isolation: worktree")}
  test: { type: script, run: "git branch --show-current", worktree_of: build }
  each: ${agent("isolation: worktree, for_each: '[1, 2]'")}
edges:
  - build -> test
  - { from: test, to: build, when: "nodes.test.visit < 2", loop: { max: 1 } }
`,
  })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root, encoding: "utf8" })
  git("init", "-q", "-b", "main")
  writeFileSync(join(p.root, "a.txt"), "a")
  git("add", "a.txt")
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a")
  p.fake.script = (r) => {
    writeFileSync(join(r.cwd, `dirty-${r.visit}`), "x")
    return "ok"
  }
  const e = await p.engine()
  const id = await start(e, "f")
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const tree = run.nodes.build!.worktree!
  assert.equal(tree.branch, `flow/${id}/build`)
  assert.equal(tree.path, join(p.base, "repo-flows", `${id}-build`))
  assert.equal((run.nodes.test!.output as { stdout: string }).stdout.trim(), tree.branch)
  assert.ok(existsSync(join(tree.path, "dirty-1")) && existsSync(join(tree.path, "dirty-2")))
  assert.deepEqual(readdirSync(join(p.base, "repo-flows")).sort(), [`${id}-build`, `${id}-each.0`, `${id}-each.1`])
})

test("an output over 256 KB is journaled as a file and read back", async () => {
  const p = project({
    f: `
version: 1
nodes:
  a: ${agent()}
  b: { type: set, values: { n: "{{ len(nodes.a.output.text) }}" } }
edges: [a -> b]
`,
  })
  p.fake.script = () => "x".repeat(300_000)
  const e = await p.engine()
  const id = await start(e, "f")
  const run = await finished(e, id)
  assert.deepEqual(run.nodes.b!.output, { n: 300_000 })
  const stored = readEvents(p.root, id).find((ev) => ev.type === "node_finished" && ev.data.node === "a")!
  assert.match((stored.data.output as { $file: string }).$file, /^nodes\/a\/1\//)
  assert.equal((readRun(p.root, id)!.nodes.a!.output as { text: string }).text.length, 300_000)
})

test("an agent's badly formed date or address is asked for again", async () => {
  const p = project({ f: `
version: 1
nodes:
  read: { type: agent, provider: fake, prompt: read, output: { type: object, required: [due], properties: { due: { type: string, format: date }, mail: { type: string, format: email } } } }
` })
  p.fake.script = (_, call) => call === 1 ? '{"due": "March 3rd", "mail": ""}' : '{"due": "2026-03-03", "mail": ""}'
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  assert.deepEqual(run.nodes.read!.output, { due: "2026-03-03", mail: "" })
  assert.equal(p.fake.calls.length, 2)
  assert.match(p.fake.calls[1]!.prompt, /output\.due: must be a date as YYYY-MM-DD/)
})
