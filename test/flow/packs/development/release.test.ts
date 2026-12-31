// The release flows of the development pack with real scripts: what is found, how it is told, and what stays unsaid.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { project, temp } from "../helpers.ts"

// Put together here, so that no file of this repository looks as if it held a key.
const secret = ["AKIA", "ABCDEFGHIJKLMNOP"].join("")

async function open(t: TestContext) {
  const p = project(t)
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.dir, encoding: "utf8" }).trim()
  const run = async (code: number, ...args: string[]) => {
    const r = await p.start(...args)
    assert.equal(r.code, code, r.out + r.err)
    return r.out
  }
  await run(0, "init", "--provider", "mock")
  await run(0, "add", "development", "--yes")
  git("init", "-q", "-b", "main")
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["tag.gpgsign", "false"]]) git("config", key!, value!)
  const commit = () => { git("add", "-A"); git("commit", "-qm", "work") }
  const needs = async () => JSON.parse(await run(0, "needs", "--json")).needs as { run: string; node: string; request: { prompt: string } }[]
  return { p, git, run, commit, needs }
}

test("security-watch tells a key once and never prints it, and a second one the next time", async (t) => {
  const { p, run, commit, needs } = await open(t)
  p.write("src/a.js", `// one\nconst key = "${secret}"\n`)
  p.write("fixtures/b.js", `"${secret}"\n`)
  commit()
  await run(3, "run", "security-watch", "ignore=fixtures")
  const [first] = await needs()
  assert.match(first!.request.prompt, /New since the last look \(1\)[^]*src\/a\.js:2: It looks like an AWS key/)
  assert.ok(!JSON.stringify(first).includes(secret))
  await run(0, "decide", first!.run, "task")
  assert.doesNotMatch(p.read(".flows/records/task/TASK-1.md"), /a\.js|AWS/)
  // Lines above it move the key, and it is still the same one.
  p.write("src/a.js", `// one\n// two\nconst key = "${secret}"\n`)
  commit()
  await run(0, "run", "security-watch", "ignore=fixtures")
  p.write("src/c.js", `"${secret}"\n`)
  commit()
  await run(3, "run", "security-watch", "ignore=fixtures", "audit=echo 2 holes; exit 1")
  const prompt = (await needs())[0]!.request.prompt
  assert.match(prompt, /src\/c\.js:1/)
  assert.match(prompt, /echo 2 holes; exit 1: The audit command failed\. The end of what it printed: 2 holes/)
  assert.doesNotMatch(prompt, /a\.js/)
})

test("release-ready goes from the last task to the tag, and a release that fails says why on the milestone", async (t) => {
  const { p, git, run, commit, needs } = await open(t)
  p.write("work.txt", "x\n")
  await run(0, "record", "new", "task", "title=Add work.txt", "status=done")
  await run(0, "record", "new", "milestone", "title=Release v1.0.0", "status=active", "version=v1.0.0")
  await run(0, "record", "set", "TASK-1", "milestone=MIL-1")
  commit()
  await run(3, "run", "release-ready", "milestone=MIL-1", "check=exit 1")
  const [asked] = await needs()
  assert.match(asked!.request.prompt, /The 1 tasks of MIL-1, Release v1\.0\.0, are done\.[^]*- TASK-1 Add work\.txt[^]*No security problem was found\.[^]*NOT looked at: the packages/)
  await run(0, "decide", asked!.run, "release")
  assert.match(await run(0, "record", "MIL-1"), /active/)
  assert.match(await run(0, "record", "log", "MIL-1"), /Not released: .*the check failed: exit 1|Not released: .*failed/)
  assert.equal(git("tag"), "")

  await run(3, "run", "release-ready", "milestone=MIL-1", "check=true")
  await run(3, "decide", (await needs())[0]!.run, "release")
  const [approve] = await needs()
  assert.equal(approve!.node, "approve")
  await run(0, "decide", approve!.run, "tag")
  assert.equal(git("tag"), "v1.0.0")
  assert.match(await run(0, "record", "MIL-1"), /reached/)
})

test("release-ready asks once about the same tasks, and does not release when one was opened again meanwhile", async (t) => {
  const { git, run, commit, needs } = await open(t)
  await run(0, "record", "new", "task", "title=Add work.txt", "status=done")
  await run(0, "record", "new", "milestone", "title=Release v1.0.0", "status=active", "version=v1.0.0")
  await run(0, "record", "set", "TASK-1", "milestone=MIL-1")
  commit()
  const byTask = ["run", "release-ready", "milestone=MIL-1", "by_itself=true"]
  await run(3, ...byTask)
  await run(0, "decide", (await needs())[0]!.run, "later")
  assert.match(await run(0, ...byTask), /It was asked about already/)
  await run(0, "record", "set", "TASK-1", "status=open")
  await run(0, "record", "set", "TASK-1", "status=done")
  await run(3, ...byTask)
  await run(0, "record", "set", "TASK-1", "status=open")
  assert.match(await run(0, "decide", (await needs())[0]!.run, "release"), /its tasks changed since the question was asked/)
  assert.equal(git("tag"), "")
  assert.match(await run(0, "record", "MIL-1"), /active/)

  await run(0, "record", "set", "TASK-1", "status=done")
  const byHand = ["run", "release-ready", "milestone=MIL-1", "check=true"]
  await run(3, ...byHand)
  await run(0, "record", "set", "MIL-1", "status=dropped")
  assert.match(await run(0, "decide", (await needs())[0]!.run, "release"), /MIL-1 is dropped now/)
  await run(0, "record", "set", "MIL-1", "status=active")
  commit()
  await run(3, ...byHand)
  await run(3, "decide", (await needs())[0]!.run, "release")
  await run(0, "record", "set", "TASK-1", "status=open")
  await run(0, "decide", (await needs())[0]!.run, "tag")
  assert.match(await run(0, "record", "MIL-1"), /active/)
  assert.match(await run(0, "record", "log", "MIL-1"), /v1\.0\.0 is tagged, but the tasks of this release changed/)
  git("tag", "-d", "v1.0.0")

  await run(0, "record", "set", "TASK-1", "status=done")
  commit()
  await run(3, ...byHand)
  await run(3, "decide", (await needs())[0]!.run, "release")
  await run(0, "record", "set", "MIL-1", "status=dropped")
  assert.match(await run(0, "decide", (await needs())[0]!.run, "tag"), /tagged|Tagged/)
  assert.match(await run(0, "record", "MIL-1"), /dropped/)
  assert.match(await run(0, "record", "log", "MIL-1"), /this release was set to dropped/)
})

test("security-watch tells a second private key in the same file and what an audit says on stderr, in another repository too", async (t) => {
  const { p, git, run, commit, needs } = await open(t)
  commit()
  const beside = temp(t)
  const site = join(beside.dir, "site")
  const other = (...args: string[]) => execFileSync("git", args, { cwd: site, encoding: "utf8" }).trim()
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml")}\nrepositories:\n  site: { path: ${site} }\n`)
  const key = (body: string) => ["-----BEGIN", "OPENSSH PRIVATE KEY-----\n"].join(" ") + `${"b3BlbnNzaC1rZXktdjEA".repeat(3)}\n${body.repeat(40)}\n${["-----END", "OPENSSH PRIVATE KEY-----"].join(" ")}\n`
  beside.write("site/id", key("a"))
  other("init", "-q", "-b", "main")
  for (const [name, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) other("config", name!, value!)
  other("add", "-A"); other("commit", "-qm", "one")
  const look = async (audit: string) => {
    await run(3, "run", "security-watch", "repository=site", `audit=${audit}`)
    const [need] = await needs()
    await run(0, "decide", need!.run, "seen")
    return need!.request.prompt
  }
  assert.match(await look("echo hole in one >&2; exit 1"), /last look \(2\)[^]*id:1: It looks like a private key[^]*hole in one/)
  beside.write("site/id", key("b"))
  other("commit", "-qam", "two")
  assert.match(await look("echo hole in two >&2; exit 1"), /last look \(2\)[^]*id:1: It looks like a private key[^]*hole in two/)
  // The same holes, and another notice: nothing new.
  assert.match(await look("echo three; echo notice 1 >&2; exit 1"), /last look \(1\)/)
  await run(0, "run", "security-watch", "repository=site", "audit=echo three; echo notice 2 >&2; exit 1")
  assert.equal((await needs()).length, 0)
  assert.equal(other("worktree", "list").split("\n").length, 1, "nothing is left beside the repository")
  assert.equal(other("branch", "--list", "flow/*"), "")
  assert.equal(git("worktree", "list").split("\n").length, 1)
})
