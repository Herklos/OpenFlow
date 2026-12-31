// The proof step of build-task and review-branch: real scripts and git, scripted agents.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, succeeded, writes } from "./helpers.ts"

const task = { task: "add feature.txt", check: "test -s feature.txt" }
const proof = 'cat feature.txt; cp feature.txt "$PROOF_DIR/shot.txt"'

test("build-task: the proof of the commit in question is shown, kept with the run and never committed", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes("feature.txt", (call) => `round ${call}\n`), review: rejectFirst(1) })
  const { run, asked } = await drive(engine, "build-task", { ...task, proof }, { approve: ["merge"] })
  succeeded(run)
  const commit = String(run.outputs!.commit)
  assert.match(asked[0]!.prompt, new RegExp(`Proof made on this commit[^]*round 2\\s+Commit ${commit}`))
  assert.doesNotMatch(asked[0]!.prompt, /round 1\n/)
  assert.deepEqual(asked[0]!.shown, [".openflow-proof/files/shot.txt"])
  assert.equal(readFileSync(join(project.root, ".flows/runs", run.id, String(run.nodes.proof!.artifacts![0]!.path)), "utf8"), "round 2\n")
  assert.equal(project.git("diff", "--name-only", "HEAD~1", "HEAD"), "feature.txt")
  assert.match(fake.calls.filter((c) => c.node === "review").at(-1)!.prompt, /shot\.txt[^]*round 2/)
})

test("build-task: a proof that shows nothing goes back to the builder, and an overridden one is said to be missing", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes("feature.txt", (call) => `round ${call}\n`) })
  const { run, asked } = await drive(engine, "build-task", { ...task, proof: "true" }, { stuck: ["override"], approve: ["keep"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /The command that shows the work failed:[^]*printed nothing and left no file/)
  assert.match(asked.at(-1)!.prompt, /There is NO proof for this commit/)
})

test("build-task: a proof of an earlier commit is not shown beside a later one", async () => {
  const project = repo()
  const { engine } = await open(project, { build: writes("feature.txt", (call) => (call === 1 ? "one\n" : `${"\n".repeat(call)}`)), review: rejectFirst(1) })
  const { run, asked } = await drive(engine, "build-task", { ...task, check: "grep -q one feature.txt", proof }, { stuck: ["override"], approve: ["keep"] })
  succeeded(run)
  assert.match(asked.at(-1)!.prompt, /There is NO proof for this commit/)
  assert.deepEqual(asked.at(-1)!.shown, [])
})

test("build-task: without a proof command the end of the check is shown", async () => {
  const project = repo()
  const { engine } = await open(project, { build: writes("feature.txt", () => "good\n") })
  const { run, asked } = await drive(engine, "build-task", { ...task, check: "echo 12 tests passed" }, { approve: ["keep"] })
  succeeded(run)
  assert.equal(run.nodes.proof!.status, "skipped")
  assert.match(asked[0]!.prompt, /The check `echo 12 tests passed` passed[^]*12 tests passed\s*$/)
})

test("review-branch: the proof is beside the question, or it says why there is none", async () => {
  const project = repo({ "tool.sh": "echo old\n" })
  project.git("switch", "-qc", "topic"); project.write("tool.sh", "echo new\n"); project.git("commit", "-qam", "new"); project.git("switch", "-q", "main")
  const review = () => ({ verdict: "accept", summary: "ok", findings: [] })
  const { engine, fake } = await open(project, { review })
  const start = (check: string, proof: string) => drive(engine, "review-branch", { branch: "topic", check, proof }, { read: ["accept"] })
  assert.match((await start("true", "sh tool.sh")).asked[0]!.prompt, /Proof made with `sh tool\.sh`[^]*new/)
  assert.match((await start("true", "exit 4")).asked[0]!.prompt, /There is NO proof: the command `exit 4` failed/)
  assert.match((await start("false", "sh tool.sh")).asked[0]!.prompt, /was not run, since the check failed/)
  assert.match(fake.calls.at(-1)!.prompt, /`sh tool\.sh` was not run, since the check failed/)
  assert.match((await start("true", "echo x > tool.sh; echo made")).asked[0]!.prompt, /These files were not as in the commit:\s+tool\.sh/)
  assert.match((await start("true", "git commit -q --allow-empty -m x; echo made")).asked[0]!.prompt, /There is NO proof[^]*failed/)
})
