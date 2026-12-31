// What build-task does when the base branch got other work between the check and the merge.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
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

test("build-task: a commit that came into the branch after the review does not ride along to the base branch", async () => {
  const project = repo({ "a.txt": lines })
  const { engine, fake } = await open(project, {
    build: edit("a.txt", (t) => t.replace("one", "ONE")),
    review: (request, call) => {
      if (call > 1) return { verdict: "accept", notes: "fine" }
      const reply = meanwhile(project, { "b.txt": "other\n" })(request, call)
      return reply
    },
  })
  const started = await engine.apply({ type: "start", flow: "build-task", inputs: { task: "Shout", check: "true" } })
  const id = started.ok ? started.run! : ""
  await engine.idle(id)
  const tree = engine.get(id)!.nodes.prepare!.worktree!.path
  writeFileSync(join(tree, "unseen.txt"), "x\n")
  execFileSync("git", ["add", "-A"], { cwd: tree }); execFileSync("git", ["commit", "-qm", "unseen"], { cwd: tree })
  await engine.apply({ type: "decide", run: id, node: "approve", choice: "merge", note: "" })
  await engine.idle(id)
  assert.ok(!existsSync(join(project.root, "unseen.txt")))
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 2)
  assert.match(fake.calls.filter((c) => c.node === "build")[1]!.prompt, /holds more than [0-9a-f]+, the last commit that was reviewed/)
  assert.match(engine.needs()[0]!.request.prompt, /work that nobody had reviewed/)
})

test("build-task: a file with no marks to take out has to be decided on, not left as one side had it", async () => {
  const project = repo({ "a b.txt": lines, "pic\"x.bin": "\0start" })
  const { engine, fake } = await open(project, {
    build: (request, call) => {
      if (call === 1) { writeFileSync(join(request.cwd, "a b.txt"), "changed\n"); writeFileSync(join(request.cwd, "pic\"x.bin"), "\0mine"); symlinkSync("mine", join(request.cwd, "link")) }
      if (call === 3) execFileSync("sh", ["-c", "git rm -qf 'a b.txt' && printf '\\0both' >'pic\"x.bin' && ln -sf both link"], { cwd: request.cwd })
      return "done"
    },
    review: (request, call) => {
      if (call === 1) { project.git("rm", "-q", "a b.txt"); symlinkSync("theirs", join(project.root, "link")) }
      return meanwhile(project, { "pic\"x.bin": "\0theirs" })(request, call)
    },
  })
  const { run } = await drive(engine, "build-task", { task: "Change", check: "true" }, { approve: ["merge", "merge"] })
  succeeded(run)
  assert.match(fake.calls.filter((c) => c.node === "build")[2]!.prompt, /still as one side left it[\s\S]*a b\.txt\nlink\npic"x\.bin/)
  assert.equal(project.read("pic\"x.bin"), "\0both")
  assert.ok(!existsSync(join(project.root, "a b.txt")))
})

for (const [how, commits] of [["left open", false], ["ended by the builder", true]] as const) test(`build-task: a conflict half solved and ${how} is not merged when a person goes on with the approved commit`, async () => {
  const project = repo({ "a.txt": lines })
  const { engine } = await open(project, {
    build: (request, call) => {
      if (call === 1) return edit("a.txt", (t) => t.replace("two", "mine"))(request, call)
      writeFileSync(join(request.cwd, "a.txt"), "one\nHALF DONE\nthree\n")
      execFileSync("git", ["add", "a.txt"], { cwd: request.cwd })
      if (commits && call === 2) execFileSync("git", ["commit", "-q", "--no-edit"], { cwd: request.cwd })
      return "BLOCKED: I do not know what they want"
    },
    review: meanwhile(project, { "a.txt": lines.replace("two", "theirs") }),
  })
  const { run } = await drive(engine, "build-task", { task: "Change two", check: "true" }, { approve: ["merge", "merge"], stuck: ["override", "stop"] })
  assert.equal(run.outputs!.merged, false)
  assert.equal(project.read("a.txt"), "one\ntheirs\nthree\n")
})

test("build-task: what was checked once does not vouch for what came after it", async () => {
  const project = repo({ "a.txt": lines, "count.txt": "0\n" })
  // From the first check on both together, the check commits a file in the worktree, and once lets the base move again.
  const check = `n=$(cat "${project.base}/n" 2>/dev/null || echo 0); echo $((n+1)) >"${project.base}/n"
    if [ $n = 1 ]; then (cd "${project.root}" && echo 1 >count.txt && git commit -qam again); fi
    if [ $n -ge 1 ]; then echo x >unseen.txt; git add unseen.txt; git commit -qm unseen; fi; true`
  const { engine, fake } = await open(project, {
    build: (request, call) => (call === 1 ? edit("a.txt", (t) => t.replace("one", "ONE"))(request, call) : "BLOCKED: not mine"),
    review: meanwhile(project, { "b.txt": "other\n" }),
  })
  const { run } = await drive(engine, "build-task", { task: "Shout", check }, { approve: ["merge", "merge"], stuck: ["override", "stop"] })
  assert.equal(run.nodes.caught_up!.visit, 1, "the first check on both together passed")
  assert.equal(fake.calls.filter((c) => c.node === "review").length, 1)
  assert.equal(run.outputs!.merged, false)
  assert.ok(!existsSync(join(project.root, "unseen.txt")))
})
