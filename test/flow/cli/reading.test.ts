// Reading commands and what they print for a program.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { ASK, MAIN, project } from "./helpers.ts"

test("every reading command takes --json", (t) => {
  const p = project(t, { ask: ASK })
  p.cli(["run", "ask"])
  const json = (...args: string[]) => {
    const done = p.cli([...args, "--json"])
    assert.equal(done.err.includes("Unknown option"), false, `${args.join(" ")}: ${done.err}`)
    return JSON.parse(done.out)
  }
  assert.equal(json("runs").runs[0].flow, "ask")
  assert.equal(json("runs", "--status", "failed").runs.length, 0)
  assert.equal(json("needs").needs[0].node, "ask")
  assert.equal(json("status", "last").needs.length, 1)
  assert.equal(json("list").flows[0].name, "ask")
  assert.equal(json("show", "ask").flow.def.name, "ask")
  assert.deepEqual(json("files", "last").files, [])
  assert.equal(json("verify").runs[0].ok, true)
  assert.deepEqual(json("roles").roles, [])
  assert.ok(json("packs").builtin.length)
  assert.deepEqual(json("rules").rules, [])
  assert.ok(json("doctor").checks.length)
  for (const args of [["limits"], ["kinds"], ["records"], ["domains"], ["stats"], ["connections"], ["digest"], ["eval"]]) json(...args)
})

const GREET = `version: 1
title: Greeting
inputs:
  who: { type: string, required: true, description: Who to greet }
  tone: { type: string, enum: [warm, plain], default: warm }
nodes:
  ask:
    type: human
    prompt: "Send this to {{ inputs.who }}?\\nSecond line."
`

test("run <flow> --help shows its inputs, a waiting run its question, and digest what is asked", (t) => {
  const p = project(t, { greet: GREET })
  const help = p.cli(["run", "greet", "--help"]).out
  assert.match(help, /who\s+string, required\s+Who to greet/)
  assert.match(help, /tone\s+string, default "warm", one of \["warm","plain"\]/)
  assert.match(help, /example: openflow run greet who=\.\.\./)
  assert.match(p.cli(["run", "--help"]).out, /^usage: openflow run <flow>/)
  const waiting = p.cli(["run", "greet", "who=Ada"])
  assert.equal(waiting.code, 3)
  assert.match(waiting.out, /ask asks:\n  Send this to Ada\?\n  Second line\.\ndecide with:/)
  const status = p.cli(["status", "last"]).out
  assert.match(status, /needs: ask: Send this to Ada\?\n/)
  assert.match(p.cli(["digest"]).out, /, ask \(r-.*\): Send this to Ada\?/)
})

test("validate and test in a worktree check that worktree", (t) => {
  const p = project(t, { greet: GREET })
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: p.root, stdio: "pipe" })
  git("init", "-q", "-b", "main")
  git("add", ".flows")
  git("commit", "-qm", "first")
  git("worktree", "add", "-q", "wt", "-b", "other")
  writeFileSync(join(p.root, "wt/.flows/flows/broken.yaml"), "version: 1\nnodes: {}\n")
  assert.equal(p.cli(["validate"]).code, 0)
  const inside = spawnSync(process.execPath, [MAIN, "validate"], { cwd: join(p.root, "wt"), encoding: "utf8" })
  assert.equal(inside.status, 1, inside.stdout)
  assert.match(inside.stdout, /broken\.yaml/)
  assert.match(inside.stderr, /worktree/)
})

test("run in a worktree says that it uses the main checkout", (t) => {
  const where = `version: 1\nnodes:\n  a: { type: script, sandbox: false, run: pwd }\noutputs: { at: "trim(nodes.a.output.stdout)" }\n`
  const p = project(t, { where })
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: p.root, stdio: "pipe" })
  git("init", "-q", "-b", "main")
  git("add", ".flows")
  git("commit", "-qm", "first")
  git("worktree", "add", "-q", "wt", "-b", "other")
  git("rm", "-rq", "--cached", ".flows")
  git("commit", "-qm", "flows are not kept in git")
  git("worktree", "add", "-q", "bare", "-b", "bare")
  const run = (dir: string) => spawnSync(process.execPath, [MAIN, "run", "where"], { cwd: join(p.root, dir), encoding: "utf8" })
  const inside = run("wt")
  assert.equal(inside.status, 0, inside.stderr)
  assert.match(inside.stderr, /running the flows of the main checkout, in its files: .*\nthis worktree has a \.flows\/ of its own.*\/wt\n/)
  assert.doesNotMatch(inside.stdout, /\/wt"/, "the step ran in the main checkout")
  for (const dir of [".", "bare"]) assert.doesNotMatch(run(dir).stderr, /worktree/, dir)
})

test("doctor and validate name the models opencode cannot take, with the fix", (t) => {
  const p = project(t, { say: "version: 1\nnodes:\n  a: { type: agent, model: opus, prompt: hi }\n  b: { type: agent, model: builder, prompt: hi }\nedges: [ a -> b ]\n" })
  writeFileSync(join(p.root, ".flows/config.yaml"), "version: 1\ndefault_provider: opencode\nproviders:\n  opencode: { type: opencode, bin: /nowhere/opencode }\nmodels:\n  builder: sonnet\n")
  for (const command of ["validate", "doctor"]) {
    const out = p.cli([command]).out
    assert.match(out, /models\.builder: "sonnet" is a short name of claude.*openflow init --models claude/, command)
    assert.match(out, /"opus" is a short name of claude/, command)
  }
})
