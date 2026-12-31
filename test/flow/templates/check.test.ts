// The check of build-task runs on the commit that is reviewed and merged, or does not pass.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { chmodSync, existsSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, succeeded, writes, type Repo, type Responder } from "./helpers.ts"

/** check.sh on the last commit of the project, with a temporary folder of its own to see what it leaves there. */
function check(p: Repo, command: string, env: Record<string, string> = {}) {
  const tmp = join(p.base, "tmp")
  p.write("../tmp/keep", "")
  const r = spawnSync("sh", [join(p.root, ".flows/scripts/check.sh")], {
    cwd: p.root, encoding: "utf8",
    env: { ...process.env, TMPDIR: tmp, CHECKOUT: "", OPENFLOW_ROOT: p.root, TESTED_COMMIT: p.git("rev-parse", "HEAD"), CHECK: command, ...env },
  })
  assert.deepEqual(readdirSync(tmp), ["keep"], "the copy is gone")
  assert.equal(p.git("worktree", "list").split("\n").length, 1)
  return { code: r.status, out: r.stdout, err: r.stderr }
}

/** A program that is no part of the check: it does `edit` in `cwd` once the check runs. `during` is the check's side of it. */
function meanwhile(p: Repo, cwd: string, edit: string) {
  spawn("sh", ["-c", `i=0; until [ -e '${p.base}/started' ]; do i=$((i+1)); [ $i -lt 400 ] || exit 1; sleep 0.05; done; ${edit}; touch '${p.base}/edited'`], { cwd, stdio: "ignore" })
}
const during = (p: Repo) => `touch '${p.base}/started'; i=0; until [ -e '${p.base}/edited' ]; do i=$((i+1)); [ $i -lt 400 ] || exit 9; sleep 0.05; done`

test("check.sh with a commit does not run on changed, new, deleted or staged files, and names them", () => {
  const p = repo({ "own.txt": "1\n", "gone.txt": "1\n", "staged.txt": "1\n", ".gitignore": "out/\n" })
  p.write("out/built.js", "ignored\n")
  p.write(".board/log/events.ndjson", "a log\n")
  p.write(".flows/records/task/TASK-1.md", "open\n")
  assert.equal(check(p, "echo ran").code, 0)
  p.write("own.txt", "2\n")
  p.write("été.txt", "new\n")
  p.write("staged.txt", "2\n")
  p.git("add", "staged.txt")
  rmSync(join(p.root, "gone.txt"))
  const r = check(p, "echo ran")
  assert.equal(r.code, 75)
  assert.equal(r.out, "")
  assert.deepEqual(r.err.split("\n").filter((line) => line.startsWith("  ")).map((line) => line.trim()), ["gone.txt", "own.txt", "staged.txt", "été.txt"])
  assert.equal(check(p, "echo ran", { TESTED_COMMIT: "" }).out, "ran\n", "without a commit nothing is compared")
  assert.equal(check(p, "echo ran", { TESTED_COMMIT: "0".repeat(40) }).code, 1)
})

test("check.sh compares with the commit it is given, also when another one was made since", () => {
  const p = repo({ "own.txt": "1\n" })
  const commit = p.git("rev-parse", "HEAD")
  p.write("own.txt", "2\n")
  p.git("commit", "-qam", "later")
  const r = check(p, "true", { TESTED_COMMIT: commit })
  assert.equal(r.code, 75)
  assert.match(r.err, /^ {2}own\.txt$/m)
})

test("check.sh passes a check that writes tracked and new files itself, and keeps the answer of one that fails", () => {
  const p = repo({ "generated.txt": "old\n", ".gitignore": "node_modules/\nsettings\n" })
  p.write("node_modules/x/index.js", "")
  p.write("settings", "needed\n")
  const writer = "test -f node_modules/x/index.js && test -f settings && echo ran && date +%s%N > generated.txt && mkdir -p report && echo r > report/new.txt"
  const r = check(p, writer)
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out, "ran\n", "what the second run prints is left out")
  assert.ok(existsSync(join(p.root, "node_modules/x/index.js")), "what the copy links to stays")
  p.git("checkout", "-q", "generated.txt")
  rmSync(join(p.root, "report"), { recursive: true })
  assert.equal(check(p, `${writer}; exit 3`).code, 3)
})

test("check.sh keeps its commit from the check, and leaves alone a COMMIT that was in the environment", () => {
  const p = repo({ "generated.txt": "old\n" })
  const seen = join(p.base, "seen")
  const r = check(p, `echo "\${TESTED_COMMIT-unset} $COMMIT" >> '${seen}'; echo new > generated.txt`, { COMMIT: "0".repeat(40) })
  assert.equal(r.code, 0, r.err)
  assert.equal(p.read("../seen"), `unset ${"0".repeat(40)}\n`.repeat(2), "in both runs")
  assert.equal(check(p, "true", { TESTED_COMMIT: "", COMMIT: "0".repeat(40) }).code, 0, "a COMMIT of others is not compared with")
})

test("check.sh fails when someone else changes a file while the check runs, and names only that one", () => {
  for (const [file, edit] of [["own.txt", "echo 2 > own.txt"], ["new.txt", "echo 2 > new.txt"]] as const) {
    const p = repo({ "own.txt": "1\n", "generated.txt": "old\n" })
    meanwhile(p, p.root, edit)
    const r = check(p, `${during(p)}; echo new > generated.txt`)
    assert.equal(r.code, 75, r.err)
    assert.match(r.err, new RegExp(`^  ${file}$`, "m"))
    assert.doesNotMatch(r.err, /generated\.txt/)
    assert.equal(p.read(file), "2\n", "the edit is not lost")
  }
})

/** Changes the files after commit number `round` of the run, as a program does that the builder left running. */
function afterCommit(p: Repo, round: number) {
  const hook = join(p.root, ".git/hooks/post-commit")
  writeFileSync(hook, `#!/bin/sh\n[ "$(git rev-list --count main..HEAD)" = ${round} ] || exit 0\necho late >> README.md\necho late > late.txt\n`)
  chmodSync(hook, 0o755)
}
const putBack: Responder = (request) => {
  const r = spawnSync("sh", ["-c", "git checkout -q README.md && rm late.txt"], { cwd: request.cwd, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  return "put back"
}
const feature = 'test "$(cat feature.txt)" = good'
const builds = (calls: Responder[]): Responder => (request, call) => calls[call - 1]!(request, call)
const good = writes("feature.txt", (call) => `good${"\n".repeat(call)}`)

test("build-task: files changed after the commit go back to the builder by name, who puts them back or has them committed", async () => {
  for (const [second, merged] of [[putBack, false], [() => "they belong to it", true]] as const) {
    const p = repo()
    afterCommit(p, 1)
    const { engine, fake } = await open(p, { build: builds([good, second]) })
    const { run } = await drive(engine, "build-task", { task: "add feature.txt", check: feature }, { approve: ["merge"] })
    succeeded(run)
    const prompts = fake.calls.filter((c) => c.node === "build").map((c) => c.prompt)
    assert.equal(prompts.length, 2)
    assert.match(prompts[1]!, /^ {2}README\.md\n {2}late\.txt$/m)
    assert.equal(fake.calls.filter((c) => c.node === "review").length, 1)
    assert.equal(run.outputs!.merged, true)
    assert.equal(existsSync(join(p.root, "late.txt")), merged)
  }
})

test("build-task: the check does not see the commit that check.sh was given", async () => {
  const p = repo()
  const { engine, fake } = await open(p, { build: good })
  const { run } = await drive(engine, "build-task", { task: "add feature.txt", check: `${feature} && ! env | grep "$(git rev-parse HEAD)"` }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 1)
})

test("build-task: putting files back after a rejection is no empty round", async () => {
  const p = repo()
  afterCommit(p, 2)
  const { engine, fake } = await open(p, { build: builds([good, good, putBack]), review: rejectFirst(1) })
  const { run, asked } = await drive(engine, "build-task", { task: "add feature.txt", check: feature }, { approve: ["merge"] })
  succeeded(run)
  assert.deepEqual(asked.map((a) => a.node), ["approve"])
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 2)
  assert.equal(run.outputs!.merged, true)
})

test("build-task: a file someone changes while the check runs is not merged untested", async () => {
  const p = repo()
  const first: Responder = (request, call) => { meanwhile(p, request.cwd, "echo late > late.txt"); return good(request, call) }
  const { engine, fake } = await open(p, { build: builds([first, () => "it belongs to it"]) })
  const { run } = await drive(engine, "build-task", { task: "add feature.txt", check: `${during(p)}; ${feature}` }, { approve: ["merge"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /^ {2}late\.txt$/m)
  assert.equal(p.read("late.txt"), "late\n")
})

test("build-task: a check that writes a tracked file passes at the first try", async () => {
  const p = repo({ "generated.txt": "old\n" })
  const { engine, fake } = await open(p, { build: good })
  const { run } = await drive(engine, "build-task", { task: "add feature.txt", check: `${feature} && date +%s%N > generated.txt` }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 1)
  assert.equal(p.read("generated.txt"), "old\n")
})
