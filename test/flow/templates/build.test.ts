import assert from "node:assert/strict"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, statuses, succeeded, writes } from "./helpers.ts"

const check = "test \"$(cat feature.txt)\" = good"
const task = { task: "add feature.txt saying good", check }
const good = writes("feature.txt", () => "good\n")
/** Passes the check and differs each round, as a builder that answers a review must. */
const changing = writes("feature.txt", (call) => `good${"\n".repeat(call)}`)

test("build-task: test, review, approval and merge of the reviewed commit", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: good })
  const { run, asked } = await drive(engine, "build-task", task, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.read("feature.txt"), "good\n")
  assert.match(project.git("log", "--oneline", "--merges", "-1"), /Merge/)
  assert.match(asked[0]!.prompt, /feature.txt \| 1/)
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 1)
})

test("build-task: a commit is named by the first line of the task, and by its round when there are more", async () => {
  const project = repo()
  const { engine } = await open(project, { build: changing, review: rejectFirst(1) })
  const { run } = await drive(engine, "build-task", { task: "\n  Add feature.txt\nIt says good.\n", check }, { approve: ["keep"] })
  succeeded(run)
  assert.deepEqual(project.git("log", "--format=%B%x00", "--no-merges", `main..${run.outputs!.branch}`).split("\0").map((m) => m.trim()).filter(Boolean), ["Add feature.txt (round 2)", "Add feature.txt"])
})

test("build-task: the log OpenBoard writes meanwhile is neither committed nor in the way of the merge; other changes are", async () => {
  const log = ".board/log/events.ndjson"
  const project = repo()
  project.write(log, "one\n"); project.write("own.txt", "mine\n")
  project.git("add", "-A"); project.git("commit", "-qm", "with a log")
  const build: typeof good = (request, call) => { writeFileSync(join(request.cwd, log), "one\nin the worktree\n"); return changing(request, call) }
  const first = await open(project, { build })
  project.write(log, "one\ntwo\n")
  const { run } = await drive(first.engine, "build-task", task, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.read(log), "one\ntwo\n")
  assert.equal(project.git("diff", "--name-only", "HEAD~1", "HEAD"), "feature.txt")
  project.write("own.txt", "changed\n")
  const blocked = await drive(first.engine, "build-task", { task: "again", check: "true" }, { approve: ["merge"] })
  assert.notEqual(blocked.run.outputs?.merged, true)
})

test("build-task: a failing check and a rejection both send the builder back", async () => {
  const project = repo()
  const { engine, fake } = await open(project, {
    build: writes("feature.txt", (call) => (call === 1 ? "bad\n" : call === 2 ? "good\n" : "good\n\n")),
    review: rejectFirst(1),
  })
  const { run } = await drive(engine, "build-task", task, { approve: ["keep"] })
  succeeded(run)
  const prompts = fake.calls.filter((c) => c.node === "build").map((c) => c.prompt)
  assert.equal(prompts.length, 3)
  assert.match(prompts[2]!, /clause 1 is missing/)
  assert.equal(run.outputs!.merged, false)
  assert.equal(run.outputs!.approved, true)
  assert.ok(!existsSync(join(project.root, "feature.txt")), "keep leaves main alone")
  assert.equal(project.git("show", `${run.outputs!.branch}:feature.txt`), "good")
})

test("build-task: a fourth rejection goes to a person", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: changing, review: rejectFirst(9) })
  const { run, asked } = await drive(engine, "build-task", task, { stuck: ["stop"] })
  succeeded(run)
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 4)
  assert.deepEqual(asked.map((a) => a.node), ["stuck"])
  assert.equal(statuses(run).approve, "skipped")
  assert.equal(run.outputs!.merged, false)
})

test("build-task: a check that never passes goes to a person, who may override", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes("feature.txt", () => "bad\n") })
  const { run } = await drive(engine, "build-task", task, { stuck: ["override"], approve: ["reject"] })
  succeeded(run)
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 4)
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 0)
  assert.equal(run.outputs!.merged, false)
})

test("build-task: a person can send the work back with a note", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: changing })
  const { run } = await drive(engine, "build-task", task, { approve: [{ choice: "changes", note: "also mention it" }, "merge"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /also mention it/)
  assert.equal(run.outputs!.merged, true)
})

test("build-task: a branch that changes .flows/ is refused before the test", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes(".flows/scripts/check.sh", () => "exit 0\n") })
  const { run } = await drive(engine, "build-task", task, { stuck: ["stop"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /changes \.flows/)
  assert.equal(statuses(run).test, "skipped")
})

test("bug-fix and chore run build-task and merge", async () => {
  for (const [flow, inputs] of [["bug-fix", { bug: "it is broken", check, proven: false }], ["chore", { change: "tidy", check }]] as const) {
    const project = repo()
    const { engine } = await open(project, { build: changing, review: rejectFirst(1) })
    const { run } = await drive(engine, flow, inputs, { approve: ["merge"] })
    succeeded(run)
    assert.equal(run.outputs!.merged, true, flow)
    assert.equal(project.read("feature.txt").trim(), "good")
  }
})

const tasks = {
  tasks: [
    { id: "b", title: "second", task: "create-b", cites: "R2", depends_on: ["a"] },
    { id: "a", title: "first", task: "create-a", cites: "R1" },
  ],
}

test("spec-change: approve the spec, then build the tasks in dependency order, each on top of the last", async () => {
  const project = repo()
  const seen: string[] = []
  const { engine, fake } = await open(project, {
    critique: rejectFirst(1),
    split: (_request, call) => (call === 1 ? { tasks: [{ ...tasks.tasks[0], depends_on: ["zz"] }] } : tasks),
    build: (request, call) => {
      const name = request.prompt.includes("create-a") ? "a" : "b"
      seen.push(`${name}:${existsSync(join(request.cwd, "a.txt"))}`)
      return writes(`${name}.txt`, () => `${name}\n`)(request, call)
    },
  })
  const { run } = await drive(engine, "spec-change", { request: "Two files", check: "true" }, { approve: ["approve", "merge", "merge"] })
  succeeded(run)
  assert.deepEqual(seen, ["a:false", "b:true"])
  assert.equal(project.read("b.txt"), "b\n")
  assert.equal(project.list("docs/specs").length, 1)
  assert.equal(fake.calls.filter((c) => c.node === "split").length, 2)
  assert.match(fake.calls.filter((c) => c.node === "split")[1]!.prompt, /does not exist/)
  assert.equal(fake.calls.filter((c) => c.node === "draft").length, 2)
})

test("spec-change: a rejected spec builds nothing", async () => {
  const project = repo()
  const { engine, fake } = await open(project)
  const { run } = await drive(engine, "spec-change", { request: "Nothing" }, { approve: ["reject"] })
  succeeded(run)
  assert.equal(statuses(run).split, "skipped")
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 0)
})

test("build-task: a builder that changes nothing goes to stuck, and override merges nothing", async () => {
  const project = repo()
  const { engine, fake } = await open(project)
  const { run, asked } = await drive(engine, "build-task", task, { stuck: ["override"] })
  succeeded(run)
  assert.deepEqual(asked.map((a) => a.node), ["stuck"])
  assert.match(asked[0]!.prompt, /the builder changed nothing: the branch has no difference from/)
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 1)
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 0)
  assert.equal(run.outputs!.approved, false)
  assert.equal(run.outputs!.merged, false)
})

test("build-task: no new change after a review comment or a note goes to stuck", async () => {
  for (const [review, answers] of [
    [rejectFirst(9), { stuck: ["override"], approve: ["keep"] }],
    [undefined, { approve: [{ choice: "changes", note: "rename it" }, "keep"], stuck: ["override"] }],
  ] as const) {
    const project = repo()
    const { engine, fake } = await open(project, { build: good, ...(review ? { review } : {}) })
    const { run, asked } = await drive(engine, "build-task", task, structuredClone(answers) as never)
    succeeded(run)
    assert.equal(fake.calls.filter((c) => c.node === "build").length, 2)
    assert.equal(fake.calls.filter((c) => c.node === "review").length, 1)
    assert.match(asked.find((a) => a.node === "stuck")!.prompt, /nothing after the work was sent back/)
  }
})

test("build-task: after a rejection, a check that failed for the computer's sake runs again on the unchanged work", async () => {
  // The second review accepts, or rejects work that then comes back unchanged.
  for (const rejections of [1, 9]) {
    const project = repo()
    const ran = join(project.base, "ran")
    const { engine, fake } = await open(project, {
      build: (request, call) => (call <= 2 ? changing(request, call) : "nothing to change"),
      review: rejectFirst(rejections),
    })
    const overloaded = `${check} && echo ran >> '${ran}' && test "$(grep -c ran '${ran}')" != 2`
    const { run, asked } = await drive(engine, "build-task", { task: task.task, check: overloaded }, rejections === 1 ? { approve: ["keep"] } : { stuck: ["stop"] })
    succeeded(run)
    assert.equal(project.read("../ran"), "ran\n".repeat(3))
    assert.equal(fake.calls.filter((c) => c.node === "review").length, 2)
    assert.equal(fake.calls.filter((c) => c.node === "build").length, rejections === 1 ? 3 : 4)
    assert.equal(project.git("rev-list", "--count", `main..${run.outputs!.branch}`), "2")
    assert.deepEqual(asked.map((a) => a.node), [rejections === 1 ? "approve" : "stuck"])
    if (rejections > 1) assert.match(asked[0]!.prompt, /nothing after the work was sent back/)
  }
})
