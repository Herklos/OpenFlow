// `access: read`.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import type { AgentRequest } from "../../../src/flow/types.ts"
import { agent, finished, project, start } from "./helpers.ts"

const FLOW = `version: 1\nnodes: { look: ${agent("access: read, retry: 2")} }\n`

function repo(flow = FLOW) {
  const p = project({ f: flow })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root, encoding: "utf8" }).trim()
  p.write("kept.txt", "one\n")
  p.write(".gitignore", "ignored.txt\n")
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@example.com")
  git("config", "commit.gpgsign", "false")
  git("add", "-A")
  git("commit", "-qm", "start")
  // Changes that were there before must not count.
  p.write("kept.txt", "edited\n")
  p.write("new.txt", "untracked\n")
  return { ...p, git }
}

async function ran(p: ReturnType<typeof repo>, act: (request: AgentRequest) => void) {
  p.fake.script = (request) => {
    act(request)
    return "ok"
  }
  const e = await p.engine()
  return finished(e, await start(e, "f"))
}

test("a read node succeeds in a dirty checkout it leaves alone, ignored files aside", async () => {
  const p = repo()
  const run = await ran(p, (r) => writeFileSync(join(r.cwd, "ignored.txt"), "x"))
  assert.equal(run.status, "succeeded")
  assert.equal(p.fake.calls[0]!.readonly, true)
})

test("a read node that changes files fails once with wrote_files, naming them, and nothing is reverted", async () => {
  const p = repo()
  const run = await ran(p, (r) => {
    writeFileSync(join(r.cwd, "kept.txt"), "again\n")
    writeFileSync(join(r.cwd, "new.txt"), "changed\n")
    writeFileSync(join(r.cwd, "made.txt"), "x")
  })
  assert.equal(run.status, "failed")
  assert.equal(run.error!.code, "wrote_files")
  assert.match(run.error!.message, /kept\.txt, made\.txt, new\.txt \(this checkout is shared/)
  assert.equal(p.fake.calls.length, 1)
  assert.equal(p.git("status", "--porcelain", "kept.txt"), "M kept.txt")
})

test("a commit counts, and so does a revert to HEAD", async () => {
  const committed = repo()
  const run = await ran(committed, () => committed.git("commit", "-qam", "sneaky"))
  assert.match(run.error!.message, /HEAD/)
  const reverted = repo()
  assert.match((await ran(reverted, () => reverted.git("checkout", "-q", "kept.txt"))).error!.message, /kept\.txt/)
})

test("outside git, access: read is refused before the agent runs", async () => {
  const p = project({ f: FLOW })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.error!.code, "not_read_only")
  assert.match(run.error!.message, /needs a git repository/)
  assert.equal(p.fake.calls.length, 0)
})

test("access: none asks for an agent without tools, tells it so, and needs no git", async () => {
  const p = project({ f: `version: 1\nnodes: { look: ${agent("access: none")} }\n` })
  p.fake.script = () => "ok"
  const e = await p.engine()
  assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")
  assert.equal(p.fake.calls[0]!.toolless, true)
  assert.equal(p.fake.calls[0]!.readonly, true)
  assert.match(p.fake.calls[0]!.prompt, /You have no tools here/)
})

test("access: none is refused beside what only tools can use", () => {
  const p = project({ f: `version: 1\nnodes: { look: ${agent("access: none, isolation: worktree")} }\n` })
  const [flow] = loadFlows(p.root, loadConfig(p.root).config)
  assert.deepEqual(flow!.problems.filter((x) => x.severity === "error").map((x) => x.path), ["nodes.look.access"])
})
