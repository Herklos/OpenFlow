// Cases made of the project's own merged work: they start from an old commit and are judged by a command.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:http"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test, type TestContext } from "node:test"
import { fromCommit } from "../../../src/flow/evals/commit/draft.ts"
import { prove } from "../../../src/flow/evals/commit/prove.ts"
import { startSpace } from "../../../src/flow/evals/commit/tree.ts"
import { parseEval } from "../../../src/flow/evals/file.ts"
import { planEval } from "../../../src/flow/evals/plan.ts"
import { previewEval } from "../../../src/flow/evals/preview.ts"
import { summarize } from "../../../src/flow/evals/results.ts"
import { runEval } from "../../../src/flow/evals/run.ts"
import { validFlows } from "../../../src/flow/testing/index.ts"
import type { AgentProvider, AgentRequest, FlowsConfig } from "../../../src/flow/types.ts"
import { MAIN } from "../cli/helpers.ts"

const TEMPLATES = join(import.meta.dirname, "../../../templates/flows")
const BROKEN = "export const add = (a, b) => a - b\n"
const FIXED = "export const add = (a, b) => a + b\n"
const TEST = 'import { test } from "node:test"\nimport assert from "node:assert"\nimport { add } from "../lib.mjs"\ntest("adds", () => assert.equal(add(2, 3), 5))\n'
const CHECK = "node --test test/add.test.mjs"
const CONFIG = "version: 1\ndefault_provider: fake\nproviders:\n  fake: { type: mock }\nmodels:\n  builder: acme/small\n  reviewer: openai/gpt-x\n"

/** A project with build-task, a commit with a bug and a merged one that fixes it and brings a test. */
function repository(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "openflow-commit-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const commit = (message: string) => {
    git("add", "-A")
    git("commit", "-q", "-m", message)
    return git("rev-parse", "HEAD")
  }
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@example.invalid")
  for (const name of ["flows", "prompts", "scripts", "skills", "roles"]) cpSync(join(TEMPLATES, name), join(root, ".flows", name), { recursive: true })
  write(".flows/config.yaml", CONFIG)
  write("lib.mjs", BROKEN)
  const before = commit("start")
  write("lib.mjs", FIXED)
  write("test/add.test.mjs", TEST)
  const merged = commit("fix(add): add the numbers\n\nTwo and three are five.")
  return { root, git, write, commit, before, merged }
}

type Seen = { request: AgentRequest; log: string; files: string[]; evals: boolean; later: boolean }

/** The model `acme/small` does the work, any other does not. `meanwhile` is what else it leaves behind. */
function builder(seen: Seen[], judged: AgentRequest[], merged: string, meanwhile?: (cwd: string) => void) {
  return (config: FlowsConfig) => new Map(Object.keys(config.providers).map((name): [string, AgentProvider] => [name, {
    name,
    async run(request) {
      if (request.node === "eval-judge") {
        judged.push(request)
        return { text: JSON.stringify({ pass: true, why: "fine" }), usage: { cost_usd: 0.01 } }
      }
      const git = (...args: string[]) => execFileSync("git", args, { cwd: request.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      let later = true
      try { git("cat-file", "-e", merged) } catch { later = false }
      seen.push({ request, later, log: git("log", "--all", "--format=%s"), files: readdirSync(request.cwd), evals: existsSync(join(request.cwd, ".flows/evals")) || existsSync(join(request.root, ".flows/evals")) })
      if (request.model === "acme/small") writeFileSync(join(request.cwd, "lib.mjs"), FIXED)
      meanwhile?.(request.cwd)
      return { text: "done", model: request.model, usage: { cost_usd: request.model === "acme/small" ? 0.1 : 0.2 } }
    },
  }]))
}

const EVAL = (at: string, from: string, more = "") => `version: 1
flow: build-task
node: build
models: [acme/small, acme/large]
cases:
  - name: add
    at: ${at}
    hide: ["test/**"]
    inputs: { task: Make add add }
    checks:
      - { run: ${CHECK}, from: ${from}, files: ["test/**"], timeout: 1m }
${more}`

test("from-commit drafts a case of the parent, hides the tests and keeps the message as the task", (t) => {
  const p = repository(t)
  const made = fromCommit(p.root, "HEAD", { check: CHECK })
  assert.deepEqual([made.at, made.from, made.tests], [p.before, p.merged, ["test/add.test.mjs"]])
  const text = readFileSync(join(p.root, made.file), "utf8")
  assert.match(text, /# The commit's message\. Rewrite it as a goal/)
  const { file, problems } = parseEval(text, made.name, validFlows(p.root))
  assert.deepEqual(problems, [])
  const [one] = file!.cases
  assert.deepEqual([one!.at, one!.hide, one!.inputs.check], [p.before, ["test/add.test.mjs"], CHECK])
  assert.match(one!.inputs.task as string, /add the numbers\n\nTwo and three/)
  assert.deepEqual(one!.checks, [{ run: CHECK, from: p.merged, files: ["test/add.test.mjs"] }])
  // A second one goes into the same file under a name of its own.
  assert.equal(fromCommit(p.root, p.merged).case, `commit ${p.merged.slice(0, 10)} (2)`)
  p.write("lib.mjs", FIXED + "// more\n")
  assert.throws(() => fromCommit(p.root, p.commit("chore: no test")), /adds or changes no test file/)
  assert.throws(() => fromCommit(p.root, p.before), /has no parent/)
  assert.throws(() => fromCommit(p.root, "--all"), /there is no commit/)
})

test("a case of build-task starts from the old commit without history and is judged by the hidden test", async (t) => {
  const p = repository(t)
  p.write(".flows/evals/add.yaml", EVAL(p.before, p.merged, "      - { judge: reviewer, ask: Is it done? }\n"))
  p.write("node_modules/lent/index.js", "module.exports = 'lent'\n")
  const seen: Seen[] = []
  const judged: AgentRequest[] = []
  const lent: string[] = []
  const { result } = await runEval(planEval(p.root, "add"), { providers: builder(seen, judged, p.merged, (cwd) => {
    lent.push(execFileSync(process.execPath, ["-p", "require('lent')"], { cwd, encoding: "utf8" }).trim(), execFileSync("git", ["status", "--porcelain", "--", "node_modules"], { cwd, encoding: "utf8" }))
  }) })
  assert.deepEqual(lent, ["lent", "", "lent", ""], "the packages of the project are found, and are no change of the work")
  assert.equal(seen.length, 2)
  for (const s of seen) {
    assert.notEqual(s.request.cwd, s.request.root, "the builder works in its worktree")
    assert.equal(s.log, "scratch\n")
    assert.equal(s.later, false, "the merged commit cannot be reached")
    assert.ok(!s.files.includes("test") && !s.evals, s.files.join())
    assert.doesNotMatch(s.request.prompt, /add\.test/)
  }
  assert.deepEqual(result.attempts.map((a) => [a.model, a.status]), [["acme/small", "passed"], ["acme/large", "failed"]])
  const [command, judge] = result.attempts[1]!.checks
  assert.equal(command!.check, `run: ${CHECK}`)
  assert.match(command!.why!, /exit code 1: [\s\S]*add\.test\.mjs[\s\S]*expected: 5/, "the hidden test ran; its name may be cut off where folders have long names")
  assert.deepEqual(judge, { check: "judge reviewer: Is it done?", ok: false, why: "not asked: a command check failed" })
  assert.equal(judged.length, 1, "no judge is paid after a failed command")
  assert.deepEqual(summarize(result).cells.map((c) => c.front ?? false), [true, false])
  const free = { ...result, attempts: result.attempts.map((a) => (a.model === "acme/large" ? { ...a, status: "error" as const, cost_usd: 0 } : a)) }
  assert.ok(!summarize(free).cells[1]!.front, "one that passed nothing is no choice, though it cost nothing")
})

test("nothing is spent on a case that proves nothing, or on a commit that is not there", async (t) => {
  const p = repository(t)
  const seen: Seen[] = []
  const refused = async (at: string, from: string, check: string, message: RegExp) => {
    p.write(".flows/evals/add.yaml", EVAL(at, from).replace(CHECK, check))
    await assert.rejects(async () => runEval(planEval(p.root, "add"), { providers: builder(seen, [], p.merged) }), message)
  }
  await refused(p.merged, p.merged, CHECK, /proves nothing: `node --test test\/add\.test\.mjs` already passes/)
  await refused(p.before, p.merged, "no-such-command", /did not run to a result: exit code 127/)
  await refused("f".repeat(40), p.merged, CHECK, /the case "add": there is no commit/)
  await refused(p.before, "nowhere", CHECK, /there is no commit "nowhere"/)
  await refused(p.before, p.before, CHECK, /no file at .* matches test\/\*\*/)
  assert.equal(seen.length, 0)
})

test("the command cannot write outside its folder, and a link the agent left is not followed", async (t) => {
  const p = repository(t)
  const outside = mkdtempSync(join(tmpdir(), "openflow-outside-"))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  writeFileSync(join(outside, "add.test.mjs"), "kept")
  p.write(".flows/evals/add.yaml", EVAL(p.before, p.merged).replace("[acme/small, acme/large]", "[acme/small]"))
  const { result } = await runEval(planEval(p.root, "add"), { providers: builder([], [], p.merged, (cwd) => symlinkSync(outside, join(cwd, "test"))) })
  assert.equal(result.attempts[0]!.status, "passed")
  assert.equal(readFileSync(join(outside, "add.test.mjs"), "utf8"), "kept")

  // Both fail in the sandbox, so the case stands: the proof finds its command failing.
  const server = createServer((_req, res) => res.end()).listen(0, "127.0.0.1")
  t.after(() => server.close())
  await once(server, "listening")
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  for (const command of [`touch ${outside}/written ${p.root}/written`, `node -e 'fetch("${url}").catch(() => process.exit(1))'`]) {
    p.write(".flows/evals/add.yaml", EVAL(p.before, p.merged).replace(CHECK, JSON.stringify(command)))
    await prove(planEval(p.root, "add"))
  }
  assert.equal(existsSync(join(outside, "written")) || existsSync(join(p.root, "written")), false)
})

test("a commit's links that lead out are not written, and hidden files stay out without `at` too", (t) => {
  const p = repository(t)
  symlinkSync("/etc", join(p.root, "out"))
  symlinkSync("lib.mjs", join(p.root, "in"))
  const linked = p.commit("links")
  const old = startSpace(p.root, "main", { at: linked, hide: ["test"] })
  t.after(old.remove)
  assert.deepEqual(readdirSync(old.root).sort(), [".flows", ".git", "in", "lib.mjs"])
  const now = startSpace(p.root, "main", { hide: ["**/*.test.*"] })
  t.after(now.remove)
  assert.equal(existsSync(join(now.root, "test/add.test.mjs")), false)
  assert.equal(execFileSync("git", ["log", "--all", "--format=%s"], { cwd: now.root, encoding: "utf8" }), "scratch\n")
})

test("a case file is read with its new keys, and what does not fit is said", (t) => {
  const p = repository(t)
  const read = (text: string) => parseEval(text, "add", validFlows(p.root))
  const bad = read(EVAL("--upload-pack=x", p.merged, '      - { run: x, files: ["../**"] }\n').replace('hide: ["test/**"]', "hide: [/etc/passwd]")).problems.map((x) => x.message).join("\n")
  assert.match(bad, /must be a commit or a tag/)
  assert.match(bad, /relative to the node's folder/)
  assert.match(bad, /go together/)
  assert.match(bad, /leave the node's folder/)
})

test("through the command line, with a command provider that does the work", (t) => {
  const p = repository(t)
  const work = `command: [sh, -c, "cat >/dev/null; printf 'export const add = (a, b) => a + b\\\\n' > lib.mjs; echo done"]`
  p.write(".flows/config.yaml", CONFIG.replace("{ type: mock }", `{ type: command, ${work} }`))
  const cli = (...args: string[]) => spawnSync(process.execPath, [MAIN, "eval", ...args], { cwd: p.root, encoding: "utf8", timeout: 60_000 })
  const made = cli("from-commit", p.merged, "--check", CHECK)
  assert.equal(made.status, 0, made.stderr)
  assert.match(made.stdout, /wrote \.flows\/evals\/build-task-build\.yaml/)
  const ran = cli("build-task-build", "--models", "acme/small,acme/large", "--yes", "--json")
  assert.equal(ran.status, 0, ran.stderr + ran.stdout)
  const { summary } = JSON.parse(ran.stdout.slice(ran.stdout.indexOf('{\n  "file"')))
  assert.deepEqual(summary.cells.map((c: { passed: number }) => c.passed), [1, 1])
  // Nothing was written into the project.
  assert.equal(readFileSync(join(p.root, "lib.mjs"), "utf8"), FIXED)
  assert.equal(p.git("worktree", "list").split("\n").length, 1)
})

test("the plan of the page gives the reason when a case proves nothing", async (t) => {
  const p = repository(t)
  p.write(".flows/evals/add.yaml", EVAL(p.merged, p.merged))
  await assert.rejects(previewEval(p.root, "add", {}), /proves nothing/)
  p.write(".flows/evals/add.yaml", EVAL(p.before, p.merged))
  assert.equal((await previewEval(p.root, "add", {})).case_runs, 2)
})
