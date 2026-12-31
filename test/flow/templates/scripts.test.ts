// The scripts run directly, without the engine.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { repo, type Repo } from "./helpers.ts"

function script(project: Repo, name: string, env: Record<string, string> = {}, input = "", args: string[] = []) {
  const bin = name.endsWith(".mjs") ? process.execPath : "sh"
  const r = spawnSync(bin, [join(project.root, ".flows/scripts", name), ...args], { cwd: project.root, encoding: "utf8", input, env: { ...process.env, OPENFLOW_ROOT: project.root, ...env } })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

test("merge.sh refuses a dirty checkout, the wrong branch and a conflict, and leaves no half merge", () => {
  const p = repo()
  p.git("checkout", "-qb", "work")
  p.write("README.md", "from the branch\n")
  p.git("commit", "-qam", "branch")
  const commit = p.git("rev-parse", "HEAD")
  const env = { BASE: "main", COMMIT: commit }
  // On the branch of the work itself, which has the commit. The base branch has not.
  assert.match(script(p, "merge.sh", env).err, /on 'work', not on 'main'/)
  p.git("checkout", "-q", "main")
  p.git("checkout", "-qb", "other")
  assert.match(script(p, "merge.sh", env).err, /not on 'main'/)
  p.git("checkout", "-q", "main")
  p.write("README.md", "dirty\n")
  assert.match(script(p, "merge.sh", env).err, /uncommitted/)
  p.git("commit", "-qam", "conflicting")
  const conflict = script(p, "merge.sh", env)
  assert.equal(conflict.code, 1)
  assert.match(conflict.err, /conflicts/)
  assert.equal(p.git("status", "--porcelain"), "")
  p.git("merge", "-qs", "ours", "-m", "by hand", commit)
  p.git("checkout", "-q", "other")
  assert.match(script(p, "merge.sh", env).out, /already merged/, "in the base branch, wherever the checkout is")
  assert.ok(!existsSync(join(p.root, ".git/openflow-merge.lock")))
})

/** A repository with one commit to merge, and what is there when the computer goes down in the middle of merging it. */
function cutOff() {
  const p = repo()
  p.git("checkout", "-qb", "work")
  p.write("new.txt", "new\n")
  p.write("README.md", "changed\n")
  p.git("add", "-A")
  p.git("commit", "-qm", "work")
  const env = { BASE: "main", COMMIT: p.git("rev-parse", "HEAD") }
  p.git("checkout", "-q", "main")
  p.write("other.txt", "other\n")
  p.git("add", "-A")
  p.git("commit", "-qm", "other")
  p.git("merge", "-q", "--no-commit", "--no-ff", env.COMMIT)
  // Of a process that is gone, and of one whose number somebody else has by now.
  p.write(".git/openflow-merge.lock/by", "1 Thu Jan 1 00:00:00 1970\n")
  return { p, env }
}

test("merge.sh goes on after a stop in the middle of its merge", () => {
  for (const state of ["open", "files only"]) {
    const { p, env } = cutOff()
    if (state === "files only") rmSync(join(p.root, ".git/MERGE_HEAD"))
    const done = script(p, "merge.sh", env)
    assert.equal(done.code, 0, `${state}: ${done.err}`)
    assert.match(done.err, /cut off is made again/)
    assert.equal(p.git("rev-list", "--count", "--merges", "HEAD"), "1")
    assert.equal(p.git("status", "--porcelain"), "")
    assert.ok(!existsSync(join(p.root, ".git/openflow-merge.lock")))
  }
})

test("merge.sh undoes nothing that somebody else changed", () => {
  for (const [file, stage] of [["other.txt", false], ["mine.txt", true]] as const) {
    const { p, env } = cutOff()
    p.write(file, "mine\n")
    if (stage) p.git("add", file)
    const refused = script(p, "merge.sh", env)
    assert.equal(refused.code, 1)
    assert.match(refused.err, /uncommitted changes/)
    assert.equal(p.read(file), "mine\n")
  }
})

test("a changed record holds up neither a merge nor a release, another change does", () => {
  const p = repo()
  const record = ".flows/records/task/TASK-1.md"
  p.write(record, "open\n")
  p.git("add", "-f", record)
  p.git("commit", "-qm", "a record")
  p.git("checkout", "-qb", "work")
  p.write("work.txt", "done\n")
  p.git("add", "work.txt")
  p.git("commit", "-qm", "work")
  const commit = p.git("rev-parse", "HEAD")
  p.git("checkout", "-q", "main")
  p.write(record, "doing\n")
  const checks = script(p, "release-checks.sh", { VERSION: "v1", CHECK: "true" })
  assert.equal(checks.err.trim(), p.git("rev-parse", "HEAD"))
  p.write("README.md", "dirty\n")
  assert.match(script(p, "merge.sh", { BASE: "main", COMMIT: commit }).err, /uncommitted/)
  assert.match(script(p, "release-checks.sh", { VERSION: "v1", CHECK: "true" }).err, /uncommitted/)
  p.git("checkout", "-q", "README.md")
  const merged = script(p, "merge.sh", { BASE: "main", COMMIT: commit })
  assert.equal(merged.code, 0, merged.err)
  assert.equal(p.git("status", "--porcelain").trim(), `M ${record}`, "the record is as it was, still not committed")
})

test("check.sh lends node_modules to a worktree and takes it back", () => {
  const p = repo()
  p.write("node_modules/x/index.js", "")
  p.git("worktree", "add", "-q", join(p.base, "tree"), "-b", "tree")
  const r = spawnSync("sh", [join(p.root, ".flows/scripts/check.sh")], { cwd: join(p.base, "tree"), encoding: "utf8", env: { ...process.env, CHECKOUT: "", OPENFLOW_ROOT: p.root, CHECK: "test -f node_modules/x/index.js && exit 3" } })
  assert.equal(r.status, 3)
  assert.ok(!existsSync(join(p.base, "tree/node_modules")))
})

test("save-doc.sh keeps existing documents and refuses unsafe folders", () => {
  const p = repo()
  const first = JSON.parse(script(p, "save-doc.sh", { DIR: "docs/x", TITLE: "A Title: with/slash\nand more" }, "one").out)
  assert.match(first.path, /^docs\/x\/\d{4}-\d\d-\d\d-a-title-with-slash-and-more\.md$/)
  const again = JSON.parse(script(p, "save-doc.sh", { DIR: "docs/x", TITLE: "A Title: with/slash\nand more" }, "one").out)
  assert.deepEqual(again, first)
  const other = JSON.parse(script(p, "save-doc.sh", { DIR: "docs/x", TITLE: "A Title: with/slash\nand more" }, "two").out)
  assert.match(other.path, /-2\.md$/)
  for (const dir of ["", "/tmp", "a/../..", ".flows/x", ".git", "a b"]) {
    assert.equal(script(p, "save-doc.sh", { DIR: dir, TITLE: "t" }, "x").code, 1, dir)
  }
  assert.equal(script(p, "save-doc.sh", { DIR: "docs/x", TITLE: "t" }, "").code, 1)
})

test("release-checks.sh and tag.sh refuse a bad name, an old tag and a moved branch", () => {
  const p = repo()
  const ok = script(p, "release-checks.sh", { VERSION: "v1", CHECK: "true" })
  assert.equal(ok.err.trim(), p.git("rev-parse", "HEAD"))
  assert.match(script(p, "release-checks.sh", { VERSION: "a b", CHECK: "true" }).err, /not a valid tag/)
  p.git("tag", "v0")
  assert.match(script(p, "release-checks.sh", { VERSION: "v0", CHECK: "true" }).err, /already exists/)
  p.git("commit", "-qm", "x", "--allow-empty")
  p.git("commit", "-qm", "y", "--allow-empty")
  const moved = script(p, "tag.sh", { VERSION: "v1", CHECKED: ok.err, NOTES_COMMIT: p.git("rev-parse", "HEAD") })
  assert.match(moved.err, /branch moved/)
  const head = p.git("rev-parse", "HEAD")
  const tag = () => script(p, "tag.sh", { VERSION: "v1", CHECKED: head, NOTES_COMMIT: head })
  assert.match(tag().out, /tagged v1 at/)
  const again = tag()
  assert.equal(again.code, 0, "after a stop between the tag and the end of the step")
  assert.match(again.out, /there already/)
})

test("check-doc.mjs: links, names, cycles and dates", () => {
  const p = repo({ "docs/specs/a.md": "a" })
  const run = (text: string) => script(p, "check-doc.mjs", {}, text)
  assert.equal(run("# T\n[a](../specs/a.md) [w](https://x.invalid) [h](#t) [r](README.md)").code, 0)
  assert.match(run("[a](docs/none.md)").err, /does not resolve/)
  assert.match(run("## A\nDepends on: B").err, /does not exist/)
  assert.match(run("## A\nDepends on: B\n## B\nDepends on: A").err, /cycle/)
  assert.match(run("## A\nDate: 2026-02-30").err, /invalid date/)
  assert.equal(run("## A\nDepends on: none").code, 0)
  assert.equal(run("  ").code, 1)
})

test("order-tasks.mjs puts dependencies first and refuses a cycle or a repeated id", () => {
  const p = repo()
  const run = (tasks: unknown) => script(p, "order-tasks.mjs", {}, JSON.stringify(tasks))
  const sorted = JSON.parse(run([{ id: "c", depends_on: ["b"] }, { id: "b", depends_on: ["a"] }, { id: "a" }]).out)
  assert.deepEqual(sorted.map((t: { id: string }) => t.id), ["a", "b", "c"])
  assert.match(run([{ id: "a", depends_on: ["a"] }]).err, /cycle/)
  assert.match(run([{ id: "a" }, { id: "a" }]).err, /twice/)
})

test("list-files.mjs and gather.sh read the repository", () => {
  const p = repo({ "docs/roadmap/plan.md": "# The plan\n" })
  assert.deepEqual(JSON.parse(script(p, "list-files.mjs", {}, "", [".", "1"]).out), ["README.md"])
  const activity = script(p, "gather.sh", {}, "", ["activity"]).out
  assert.match(activity, /start/)
  assert.match(activity, /# The plan/)
  assert.equal(script(p, "deploy.sh", { COMMIT: "c", TARGET: "t" }).code, 1)
})
