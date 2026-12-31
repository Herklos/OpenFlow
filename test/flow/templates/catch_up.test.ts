// What build-task does when the base branch got other work between the check and the merge.
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { drive, open, repo, succeeded, type Repo, type Responder } from "./helpers.ts"

const edit = (file: string, change: (text: string, call: number) => string, said = "done"): Responder => (request, call) => {
  const path = join(request.cwd, file)
  writeFileSync(path, change(readFileSync(path, "utf8"), call))
  return said
}
/** Another person's work reaches the base branch while the reviewer is at it. */
const meanwhile = (project: Repo, files: Record<string, string>, times = 1): Responder => (_request, call) => {
  if (call <= times) {
    for (const [path, text] of Object.entries(files)) project.write(path, text)
    project.git("add", "-A")
    project.git("commit", "-qm", `other work ${call}`)
  }
  return { verdict: "accept", notes: "fine" }
}
const lines = "one\ntwo\nthree\n"

test("build-task: work that stands beside what was merged meanwhile is checked with it, then merged without asking again", async () => {
  const project = repo({ "a.txt": lines })
  const { engine, fake } = await open(project, { build: edit("a.txt", (t) => t.replace("one", "ONE")), review: meanwhile(project, { "b.txt": "other\n" }) })
  const { run, asked } = await drive(engine, "build-task", { task: "Shout", check: "grep -q ONE a.txt" }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  assert.equal(asked.length, 1)
  assert.equal(fake.calls.filter((c) => c.node === "build").length, 1)
  assert.equal(project.read("a.txt"), "ONE\ntwo\nthree\n")
  assert.equal(project.read("b.txt"), "other\n")
  assert.equal(run.nodes.retest!.visit, 1)
  assert.equal(project.git("rev-parse", "HEAD^{tree}"), project.git("rev-parse", `${run.outputs!.commit}^{tree}`), "what was merged is what was checked")
})

test("build-task: two changes that only fail together never reach the base branch, and go back to the builder", async () => {
  const project = repo({ "name.txt": "old\n" })
  // The other work uses the old name, in a file this task has never seen.
  const check = 'for f in use*.txt; do [ ! -f "$f" ] || [ "$(cat "$f")" = "$(cat name.txt)" ] || { echo "$f uses another name"; exit 1; }; done'
  const { engine, fake } = await open(project, {
    build: (request, call) => {
      if (call === 1) return edit("name.txt", () => "new\n")(request, call)
      return edit("use.txt", () => "new\n")(request, call)
    },
    review: meanwhile(project, { "use.txt": "old\n" }),
  })
  const { run, asked } = await drive(engine, "build-task", { task: "Rename", check }, { approve: ["merge", "merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.read("use.txt"), "new\n")
  const prompt = fake.calls.filter((c) => c.node === "build")[1]!.prompt
  assert.match(prompt, /the check fails on both together/)
  assert.match(prompt, /use\.txt uses another name/)
  assert.match(asked[1]!.prompt, /You approved an earlier commit\. main had moved on by then, and the check failed on both together/)
  assert.match(fake.calls.filter((c) => c.node === "review")[1]!.prompt, /This work was approved before/)
})

test("build-task: a conflict is solved by the builder, and marks that are left in a file are refused", async () => {
  const project = repo({ "a.txt": lines })
  const { engine, fake } = await open(project, {
    build: edit("a.txt", (t, call) => (call === 1 ? t.replace("two", "mine") : call === 2 ? `${t}more\n` : "one\nmine and theirs\nthree\n")),
    review: meanwhile(project, { "a.txt": lines.replace("two", "theirs") }),
  })
  const { run, asked } = await drive(engine, "build-task", { task: "Change two", check: "true" }, { approve: ["merge", "merge"] })
  succeeded(run)
  const prompts = fake.calls.filter((c) => c.node === "build").map((c) => c.prompt)
  assert.equal(prompts.length, 3)
  assert.match(prompts[1]!, /the two conflict\. A merge is open[\s\S]*\na\.txt\n/)
  assert.match(prompts[2]!, /marks of a conflict[\s\S]*a\.txt/)
  assert.match(asked[1]!.prompt, /the two conflicted in a\.txt/)
  assert.equal(project.read("a.txt"), "one\nmine and theirs\nthree\n")
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.git("status", "--porcelain", "--", "a.txt"), "")
})

test("build-task: a conflict nobody solves merges nothing", async () => {
  const project = repo({ "a.txt": lines })
  const { engine } = await open(project, {
    build: edit("a.txt", (t, call) => (call === 1 ? t.replace("two", "mine") : `${t}x\n`)),
    review: meanwhile(project, { "a.txt": lines.replace("two", "theirs") }),
  })
  const { run } = await drive(engine, "build-task", { task: "Change two", check: "true" }, { approve: ["merge"], stuck: ["stop"] })
  assert.equal(run.outputs!.merged, false)
  assert.equal(project.read("a.txt"), "one\ntheirs\nthree\n")
})

test("build-task: a base branch that moves on again is caught up with again", async () => {
  const project = repo({ "a.txt": lines, "count.txt": "0\n" })
  // The check itself lets other work in, twice: once in the first check on both together, and once in the second.
  const check = `cd "${project.root}" && n=$(cat .git/n 2>/dev/null || echo 0) && echo $((n+1)) >.git/n && if [ $n = 1 ] || [ $n = 2 ]; then echo $n >count.txt && git commit -qam "other $n"; fi`
  const { engine } = await open(project, { build: edit("a.txt", (t) => t.replace("one", "ONE")), review: meanwhile(project, { "b.txt": "other\n" }) })
  const { run } = await drive(engine, "build-task", { task: "Shout", check }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.nodes.retest!.visit, 3)
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.read("a.txt"), "ONE\ntwo\nthree\n")
  assert.equal(project.read("count.txt"), "2\n")
})

test("build-task: files that the check itself writes are not in the way of catching up", async () => {
  const project = repo({ "a.txt": lines, "made.txt": "0\n" })
  const { engine } = await open(project, { build: edit("a.txt", (t) => t.replace("one", "ONE")), review: meanwhile(project, { "made.txt": "1\n" }) })
  const { run } = await drive(engine, "build-task", { task: "Shout", check: "echo made >made.txt; echo x >new.txt" }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  assert.equal(project.read("made.txt"), "1\n")
})
