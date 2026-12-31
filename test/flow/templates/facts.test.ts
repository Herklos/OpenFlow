// What build-task counts, what it asks a repair to prove, and what it keeps of the reviews.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { drive, open, repo, succeeded, TEMPLATES, writes, type Repo, type Responder } from "./helpers.ts"

const facts = (project: Repo, sensitive = "") =>
  JSON.parse(execFileSync(process.execPath, [join(TEMPLATES, "scripts/facts.mjs")], { cwd: project.root, encoding: "utf8", env: { ...process.env, BASE: "main", COMMIT: "HEAD", SENSITIVE: sensitive } }))

test("facts: lines, tests, switched off tests, package files and sensitive files", () => {
  const project = repo({
    "test/a.test.js": 'test("a", () => {})\ntest("b", () => {})\ntest("c", () => {})\n',
    "tests/test_b.py": "def test_one():\n    pass\n",
    "gone_test.go": "func TestGone(t *testing.T) {}\n",
    "package.json": "{}\n",
    "src/billing/pay.js": "1\n",
  })
  project.git("checkout", "-qb", "work")
  project.write("test/a.test.js", 'test("a", () => {})\ntest.skip("b", () => {})\n')
  project.write("package.json", '{"name":"x"}\n')
  project.write("src/billing/pay é.js", "2\n")
  project.git("rm", "-q", "gone_test.go")
  project.git("add", "-A"); project.git("commit", "-qm", "work")
  const said = facts(project, "src/billing/**\n\n*.sql")
  assert.equal(said.files, 4)
  assert.deepEqual(said.tests, { before: 4, after: 2 })
  assert.deepEqual(said.skipped, ["test/a.test.js"])
  assert.deepEqual(said.dependencies, ["package.json"])
  assert.deepEqual(said.sensitive, ["src/billing/pay é.js"])
  assert.match(said.text, /2 fewer tests/)
  assert.match(said.text, /Tests switched off/)
  assert.equal(said.commit, project.git("rev-parse", "HEAD"))
})

test("facts: work beside a base that moved on counts only its own changes", () => {
  const project = repo({ "a.txt": "1\n" })
  project.git("checkout", "-qb", "work")
  project.write("a.txt", "1\n2\n"); project.git("commit", "-qam", "work")
  project.git("checkout", "-q", "main"); project.write("b.txt", "1\n"); project.git("add", "-A"); project.git("commit", "-qm", "other")
  project.git("checkout", "-q", "work")
  const said = facts(project)
  assert.deepEqual([said.files, said.added, said.removed, said.sensitive.length], [1, 1, 0, 0])
  assert.equal(said.text, "1 file, 1 lines added and 0 removed.\nNo test file was changed.")
})

const put = (request: { cwd: string }, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(request.cwd, path)), { recursive: true }); writeFileSync(join(request.cwd, path), text) }
}
const check = 'for f in tests/*.sh; do sh "$f" || exit 1; done'
const wrong = { "sum.sh": "echo $(($1 - $2))\n", "tests/old.sh": "true\n" }

test("bug-fix: a test that also passes without the fix is sent back, and one that shows the fault is accepted", async () => {
  const project = repo(wrong)
  const build: Responder = (request, call) => {
    put(request, { "sum.sh": "echo $(($1 + $2))\n" })
    // First no test at all, then one that proves nothing, then one that shows the fault.
    if (call === 2) put(request, { "tests/sum.sh": '[ "$(sh sum.sh 0 0)" = 0 ]\n' })
    if (call === 3) put(request, { "tests/sum.sh": '[ "$(sh sum.sh 2 2)" = 4 ]\n' })
    if (call === 1) put(request, { "note.txt": "x\n" })
    if (call === 2) rmSync(join(request.cwd, "note.txt"))
    return "done"
  }
  const { engine, fake } = await open(project, { build })
  const { run, asked } = await drive(engine, "bug-fix", { bug: "It subtracts", check }, { approve: ["merge"] })
  succeeded(run)
  const prompts = fake.calls.filter((c) => c.node === "build").map((c) => c.prompt)
  assert.equal(prompts.length, 3)
  assert.match(prompts[0]!, /This repairs a fault/)
  assert.match(prompts[1]!, /comes with no test/)
  assert.match(prompts[2]!, /also pass on the code without the fix[\s\S]*tests\/sum\.sh/)
  assert.match(asked[0]!.prompt, /Its tests fail on the code without this change/)
  assert.equal(project.read("sum.sh"), "echo $(($1 + $2))\n")
  assert.equal(project.git("worktree", "list").split("\n").filter((l) => l.includes("/tree")).length, 0)
})

test("build-task: the run without the fix builds in its own copy, and leaves the build of the fix alone", async () => {
  const project = repo({ ".gitignore": "dist/\n", "src.txt": "bad\n" })
  const { engine } = await open(project, { build: (request) => { put(request, { "src.txt": "good\n", "tests/a.sh": "grep -q good dist/src.txt\n" }); return "done" } })
  const { run } = await drive(engine, "build-task", { task: "x", fails_before: true, check: "mkdir -p dist && cp src.txt dist/ && sh tests/a.sh" }, { approve: ["keep"] })
  succeeded(run)
  assert.equal(execFileSync("cat", [join(run.nodes.prepare!.worktree!.path, "dist/src.txt")], { encoding: "utf8" }), "good\n")
})

test("build-task: what a test compares with goes along to the code without the fix, so it does not fail for want of it", async () => {
  const project = repo({ "say.sh": "echo hi\n" })
  const { engine, fake } = await open(project, { build: (request, call) => {
    put(request, { "say.sh": call === 1 ? "# only words\necho hi\n" : "echo hello\n", "tests/want.txt": call === 1 ? "hi\n" : "hello\n", "tests/a.sh": '[ "$(sh say.sh)" = "$(cat tests/want.txt)" ]\n' })
    return "done"
  } })
  const { run } = await drive(engine, "build-task", { task: "x", fails_before: true, check: "sh tests/a.sh" }, { approve: ["keep"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /also pass on the code without the fix/)
})

test("build-task: a quick check that fails saves the whole one", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes("a.txt", (call) => (call === 1 ? "bad\n" : "good\n")) })
  const { run } = await drive(engine, "build-task", { task: "x", quick: "grep -q good a.txt", check: `echo ran >>"${project.base}/ran"` }, { approve: ["keep"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /the quick check failed, so the whole check did not run: grep -q good a\.txt/)
  assert.equal(execFileSync("cat", [join(project.base, "ran")], { encoding: "utf8" }), "ran\n")
})

test("build-task: findings and what hindered are kept over the rounds, and the rule on trial is held against the person", async () => {
  const project = repo()
  const finding = { weight: "should_fix", where: "a.txt:1", what: "too short", rule: "RULE-1" }
  const { engine, fake } = await open(project, {
    build: (request, call) => { put(request, { "a.txt": "x\n".repeat(call) }); return call === 1 ? "done\nHINDERED: the lint prints nothing\nbye" : "done" },
    review: (_request, call) => (call === 1 ? { verdict: "reject", notes: "no", findings: [finding], hindered: "no way to run it" } : { verdict: "accept", notes: "ok", findings: [{ weight: "minor", what: "a typo" }] }),
  })
  const { run, asked } = await drive(engine, "build-task", { task: "x", check: "true", rules: "RULE-1: files are long", sensitive: "secret/**" }, { approve: [{ choice: "changes", note: "longer" }, "merge"] })
  succeeded(run)
  const kept = run.outputs!.findings as { commit: string; where: string | null; what: string }[]
  assert.deepEqual({ ...finding, commit: kept[0]!.commit }, kept[0])
  assert.deepEqual(kept.map((f) => f.what), ["too short", "a typo", "a typo"])
  assert.deepEqual(kept.map((f) => project.git("show", "--format=%s", "-s", f.commit.split("..")[1]!)), ["x", "x (round 2)", "x (round 3)"], "each with the commit it was seen in")
  assert.deepEqual(run.outputs!.hindered, ["Builder: the lint prints nothing", "Reviewer: no way to run it"])
  assert.equal(run.outputs!.trial, "wrong")
  assert.match(asked[0]!.prompt, /- minor: a typo \(no place given\)/)
  assert.match(asked[0]!.prompt, /1 file, 2 lines added and 0 removed/)
  assert.doesNotMatch(asked[0]!.prompt, /trial|rule would/)
  assert.match(fake.calls.find((c) => c.node === "review")!.prompt, /RULE-1: files are long/)
})

test("build-task: the rule on trial agrees with a small accepted change and asks about a sensitive one", async () => {
  const project = repo()
  const { engine } = await open(project, { build: writes("secret/key.txt", (call) => `${call}\n`) })
  const agreed = await drive(engine, "build-task", { task: "x", check: "true" }, { approve: ["keep"] })
  assert.deepEqual([agreed.run.outputs!.trial, agreed.run.outputs!.against], ["agreed", []])
  const asks = await drive(engine, "build-task", { task: "y", check: "true", sensitive: "secret/**" }, { approve: ["reject"] })
  assert.deepEqual([asks.run.outputs!.trial, asks.run.outputs!.against], ["asked", ["sensitive files changed"]])
})
