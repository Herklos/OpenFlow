// What the builder and the reviewer of build-task are told, and what they find in their worktree.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, succeeded, writes, type Repo, type Responder } from "./helpers.ts"

const changing = writes("feature.txt", (call) => `good${"\n".repeat(call)}`)
const task = { task: "add feature.txt", check: "grep -q good feature.txt" }
const HEADINGS = /^(Notes from earlier|Commit refused|Check output|Reviewer|Person)/gm
const headings = (prompt: string) => [...prompt.matchAll(HEADINGS)].map((m) => m[1])

test("build-task: the first prompt has no heading for a note, a later one names the commit and only the notes there are", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes("feature.txt", (call) => (call === 1 ? "bad\n" : `good${"\n".repeat(call)}`)), review: rejectFirst(1) })
  const { run } = await drive(engine, "build-task", task, { approve: [{ choice: "changes", note: "rename it" }, "keep"] })
  succeeded(run)
  const prompts = fake.calls.filter((c) => c.node === "build").map((c) => c.prompt)
  assert.deepEqual(prompts.map(headings), [[], ["Notes from earlier", "Check output"], ["Notes from earlier", "Reviewer"], ["Notes from earlier", "Person"]])
  assert.match(prompts[0]!, /^Implement this task/)
  const commits = project.git("rev-list", "--reverse", `main..${run.outputs!.branch}`).split("\n")
  prompts.slice(1).forEach((prompt, i) => {
    assert.doesNotMatch(prompt, /Implement this task/)
    assert.match(prompt.split("\n")[0]!, new RegExp(`committed on this branch as ${commits[i]}: .*This round fixes what is named below`))
  })
  assert.match(prompts[2]!, /\nReviewer:\nclause 1 is missing/)
  assert.match(prompts[3]!, /\nPerson:\nrename it/)
})

test("build-task: a refused commit is named to the builder, with where the work is", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { build: writes(".flows/scripts/check.sh", () => "exit 0\n") })
  const { run } = await drive(engine, "build-task", task, { stuck: ["stop"] })
  succeeded(run)
  const second = fake.calls.filter((c) => c.node === "build")[1]!.prompt
  assert.match(second, /^You have worked on this task before/)
  assert.deepEqual(headings(second), ["Notes from earlier", "Commit refused"])
  assert.match(second, new RegExp(`in the commit ${project.git("rev-parse", run.outputs!.branch as string)}`))
})

test("build-task: a commit that a hook stops in a later round still names the earlier one", async () => {
  const project = repo()
  const hook = join(project.root, ".git/hooks/pre-commit")
  const { engine, fake } = await open(project, {
    build: changing,
    review: () => {
      mkdirSync(join(hook, ".."), { recursive: true })
      writeFileSync(hook, "#!/bin/sh\necho the hook says no >&2\nexit 1\n")
      chmodSync(hook, 0o755)
      return { verdict: "reject", notes: "clause 1 is missing" }
    },
  })
  const { run } = await drive(engine, "build-task", task, { stuck: ["stop"] })
  succeeded(run)
  const third = fake.calls.filter((c) => c.node === "build")[2]!.prompt
  assert.match(third, new RegExp(`Commit refused:\\nthe hook says no\\n.*earlier rounds is in the commit ${project.git("rev-parse", run.outputs!.branch as string)}`))
})

test("build-task: the reviewer is told that the work is committed by now", async () => {
  const { engine, fake } = await open(repo(), { build: (request, call) => { changing(request, call); return "The changes are not committed." } })
  succeeded((await drive(engine, "build-task", task, { approve: ["keep"] })).run)
  assert.match(fake.calls.find((c) => c.node === "review")!.prompt, /commit\.sh, committed the changes[^]*The changes are not committed\./)
})

const LENT = /packages installed in the main checkout are lent/
const install = (dir: string) => {
  for (const path of ["x/index.js", "@s/y/index.js", ".bin/tool"]) {
    mkdirSync(join(dir, "node_modules", path, ".."), { recursive: true })
    writeFileSync(join(dir, "node_modules", path), "theirs\n")
  }
}
const sees = (cwd: string) => ["x/index.js", "@s/y/index.js", ".bin/tool"].map((path) => existsSync(join(cwd, "node_modules", path)))

/** build-task where both agents look for the packages, and the builder installs one more. */
async function withPackages(project: Repo, inputs: Record<string, string> = {}) {
  const seen: boolean[][] = []
  const look = (then: Responder): Responder => (request, call) => { seen.push(sees(request.cwd)); return then(request, call) }
  const build: Responder = (request, call) => {
    if (existsSync(join(request.cwd, "node_modules"))) {
      assert.ok(!lstatSync(join(request.cwd, "node_modules")).isSymbolicLink())
      for (const path of ["new", "@s/new"]) mkdirSync(join(request.cwd, "node_modules", path), { recursive: true })
    }
    return changing(request, call)
  }
  const { engine, fake } = await open(project, { build: look(build), review: look(rejectFirst(1)) })
  const { run } = await drive(engine, "build-task", { ...task, ...inputs }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(run.outputs!.merged, true)
  return { seen, prompts: fake.calls.map((c) => c.prompt) }
}

test("build-task: both agents have the packages of the main checkout, told so, and nothing of them is committed", async () => {
  for (const ignored of ["node_modules/\n", "node_modules\n", "node_modules/*\n"]) {
    const project = repo({ ".gitignore": ignored })
    install(project.root)
    const { seen, prompts } = await withPackages(project)
    assert.deepEqual(seen, Array(4).fill([true, true, true]))
    for (const prompt of prompts) assert.match(prompt, LENT)
    assert.equal(project.git("diff", "--name-only", "HEAD~1", "HEAD"), "feature.txt")
    assert.deepEqual([project.list("node_modules").sort(), project.list("node_modules/@s")], [[".bin", "@s", "x"], ["y"]], "an install in the worktree stays there")
  }
})

/** The files below a folder with what is in them, links by where they lead. */
const contents = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((entry) => {
  const path = join(dir, entry.name)
  return entry.isDirectory() ? [path, ...contents(path)] : [`${path}: ${entry.isSymbolicLink() ? readlinkSync(path) : readFileSync(path, "utf8")}`]
})

test("build-task: what package managers keep beside the packages is there for the check and both agents, and an install changes none of it in the main checkout", async () => {
  const project = repo({ ".gitignore": "node_modules/\n" })
  const store = "node_modules/.pnpm/x@1/node_modules"
  const kept = [
    "node_modules/.modules.yaml", "node_modules/.yarn-state.yml", "node_modules/.prisma/client/index.js",
    "node_modules/.pnpm/lock.yaml", `${store}/x/index.js`, "node_modules/.pnpm/@s+y@1/node_modules/@s/y/index.js", "node_modules/.pnpm/node_modules/z/index.js",
  ]
  for (const path of kept) project.write(path, "theirs\n")
  symlinkSync(".pnpm/x@1/node_modules/x", join(project.root, "node_modules/x"))
  const before = contents(join(project.root, "node_modules"))
  const read = (cwd: string) => [...kept, "node_modules/x/index.js"].map((path) => (existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), "utf8") : `no ${path}`))
  const all = Array(kept.length + 1).fill("theirs\n")
  const build: Responder = (request, call) => {
    assert.deepEqual(read(request.cwd), all)
    // As an install does: it writes the state, and puts another folder where a package is.
    for (const path of kept) {
      const replaced = path.match(/^.*\.pnpm\/.*node_modules\/(@s\/)?[xyz](?=\/)/)?.[0]
      if (replaced) {
        rmSync(join(request.cwd, replaced), { recursive: true })
        mkdirSync(join(request.cwd, replaced))
      }
      writeFileSync(join(request.cwd, path), "ours\n")
    }
    return changing(request, call)
  }
  const review: Responder = (request) => { assert.deepEqual(read(request.cwd), [...all.slice(1).fill("ours\n"), "theirs\n"]); return { verdict: "accept", notes: "fine" } }
  const { engine } = await open(project, { build, review })
  const check = [...kept, "node_modules/x/index.js"].map((path) => `test -f '${path}'`).join(" && ")
  const { run } = await drive(engine, "build-task", { ...task, check }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(project.git("diff", "--name-only", "HEAD~1", "HEAD"), "feature.txt")
  assert.deepEqual(contents(join(project.root, "node_modules")), before)
})

test("build-task: in another repository the packages are those of its own checkout", async () => {
  const project = repo({ ".gitignore": "node_modules/\n" })
  const site = join(project.base, "site")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: site, encoding: "utf8" }).trim()
  mkdirSync(site)
  writeFileSync(join(site, ".gitignore"), "node_modules/\n")
  git("init", "-q", "-b", "main")
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git("config", key!, value!)
  git("add", "-A")
  git("commit", "-qm", "start")
  install(site)
  project.write(".flows/config.yaml", `${project.read(".flows/config.yaml")}\nrepositories:\n  site: { path: ../site, base_branch: main }\n`)
  const { seen } = await withPackages(project, { repository: "site" })
  assert.deepEqual(seen, Array(4).fill([true, true, true]))
  assert.equal(git("diff", "--name-only", "HEAD~1", "HEAD"), "feature.txt")
})

test("build-task: without packages, or with a node_modules git does not ignore, nothing is lent and nothing is said", async () => {
  for (const installed of [false, true]) {
    const project = repo()
    if (installed) install(project.root)
    const { seen, prompts } = await withPackages(project)
    assert.deepEqual(seen, Array(4).fill([false, false, false]))
    for (const prompt of prompts) assert.doesNotMatch(prompt, /node_modules/)
  }
})

test("build-task: a long first line is cut at a word for the subject and kept whole in the body", async () => {
  const words = "Say in the build prompt which commit holds the earlier work of the builder and why"
  const accents = "é".repeat(100)
  for (const [line, subject] of [
    [words, "Say in the build prompt which commit holds the earlier work of the"],
    [`${"a".repeat(65)} seven! more`, `${"a".repeat(65)} seven!`],
    [accents, accents.slice(0, 72)],
    ["Add feature.txt", undefined],
  ] as const) {
    const project = repo()
    const { engine } = await open(project, { build: changing, review: rejectFirst(1) })
    const { run } = await drive(engine, "build-task", { ...task, task: `${line}\nMore of it.` }, { approve: ["keep"] })
    succeeded(run)
    const messages = project.git("log", "--format=%B%x00", `main..${run.outputs!.branch}`).split("\0").map((m) => m.trim()).filter(Boolean)
    const body = subject === undefined ? "" : `\n\n${line}`
    assert.deepEqual(messages, [`${subject ?? line} (round 2)${body}`, `${subject ?? line}${body}`])
  }
})
