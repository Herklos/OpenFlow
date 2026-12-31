// A step cut by the end of the host: it goes on where it was, not for ever, and never twice at the same time.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { processStart } from "../../../src/lock.ts"
import { noteWork, stopLeftovers } from "../../../src/flow/providers/leftover.ts"
import { ensureTree } from "../../../src/flow/run/exec/worktree.ts"
import { writeUsed } from "../../../src/flow/run/state/usage.ts"
import { project as cliProject, until as wait } from "../cli/helpers.ts"
import { agent, finished, project, send, start, until } from "../run/helpers.ts"

const flow = (rest = "") => `\nversion: 1\nnodes:\n  a: ${agent(rest)}\n`
const at = (attempt: number) => ({ node: "a", visit: 1, attempt })

test("an agent goes on in its session and is told that it was cut", async () => {
  const p = project({ f: flow() })
  p.fake.script = (_, call) => (call === 1 ? "hang" : "ok")
  const first = await p.engine()
  const id = await start(first, "f")
  await until(() => p.fake.held.length === 1)
  writeUsed(p.root, id, at(1), { usage: { output_tokens: 5 }, session: "s-1", doing: "editing a.txt" })
  await first.close()
  const run = await finished(await p.engine(), id)
  assert.equal(run.status, "succeeded")
  assert.equal(p.fake.calls[1]!.session, "s-1")
  assert.match(p.fake.calls[1]!.prompt, /^You were cut off part way because the computer or OpenFlow stopped.*editing a\.txt/)
  assert.doesNotMatch(p.fake.calls[1]!.prompt, /budget/)
})

test("without a session it starts again, and is told to look at what is there", async () => {
  const p = project({ f: flow() })
  p.fake.script = (_, call) => (call === 1 ? "hang" : "ok")
  const first = await p.engine()
  const id = await start(first, "f")
  await until(() => p.fake.held.length === 1)
  await first.close()
  await finished(await p.engine(), id)
  assert.equal(p.fake.calls[1]!.session, undefined)
  assert.ok(p.fake.calls[1]!.prompt.startsWith(p.fake.calls[0]!.prompt))
  assert.match(p.fake.calls[1]!.prompt, /## An earlier attempt[^]*cut off part way[^]*look at what is there/)
})

test("the third cut in a row asks; a yes gives three more, an end in between counts from zero", async () => {
  const p = project({ f: flow() })
  p.fake.script = () => "hang"
  let engine = await p.engine()
  const id = await start(engine, "f")
  for (const cut of [1, 2, 3]) {
    await until(() => p.fake.calls.length === cut)
    await engine.close()
    engine = await p.engine()
  }
  await engine.idle(id)
  assert.equal(p.fake.calls.length, 3)
  const [need] = engine.needs()
  assert.equal(need!.request.kind, "interrupted")
  assert.match(need!.request.prompt, /each of the last 3 times the host stopped/)
  await send(engine, { type: "decide", run: id, node: "a", choice: "rerun" })
  await until(() => p.fake.calls.length === 4)
  await engine.close()
  p.fake.script = () => "ok"
  assert.equal((await finished(await p.engine(), id)).status, "succeeded")
})

test("a script of a killed host is stopped before it is made again", async (t) => {
  const p = cliProject(t, { f: `version: 1\nnodes:\n  s: { type: script, sandbox: false, on_interrupt: rerun, run: 'echo "start $$" >> steps; sleep 3; echo "end $$" >> steps' }\n` })
  const steps = () => (existsSync(join(p.root, "steps")) ? readFileSync(join(p.root, "steps"), "utf8").trim().split("\n") : [])
  const first = p.start(["up", "--no-web"])
  const id = p.cli(["run", "f", "--detach"]).out.trim()
  await wait(() => steps().length === 1)
  first.child.kill("SIGKILL")
  await new Promise((done) => first.child.once("exit", done))
  const second = p.start(["up", "--no-web"])
  t.after(() => second.child.kill("SIGKILL"))
  await wait(() => steps().length === 2)
  await wait(() => p.cli(["status", id]).out.includes("succeeded"))
  const [one, two, end] = steps()
  assert.match(one!, /^start/)
  assert.notEqual(one, two)
  assert.equal(end, two!.replace("start", "end"))
  assert.equal(steps().length, 3)
  assert.match(p.cli(["status"]).out, /last stop: OpenFlow was cut off from .*1 step cut, started again/)
})

test("a process that only has the number of an old step is left, and so is one of a living host", (t) => {
  const { root } = project({})
  const quiet = () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" })
  const [other, mine] = [quiet(), quiet()]
  t.after(() => { for (const child of [other, mine]) child.kill("SIGKILL") })
  const dir = join(root, ".flows/state/work")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "1.json"), JSON.stringify({ pid: other.pid, start: "1", owner: spawnSync(process.execPath, ["-e", ""]).pid, owner_start: "1" }))
  const forget = noteWork(root, mine.pid)
  stopLeftovers(root, () => assert.fail("nothing is stopped"))
  assert.ok(processStart(other.pid!) && processStart(mine.pid!))
  assert.deepEqual(readdirSync(dir), [`${mine.pid}.json`])
  forget()
  assert.deepEqual(readdirSync(dir), [])
})

test("the lock a cut git left in a worktree is taken away, a new one is not", () => {
  const { root } = project({})
  const git = (cwd: string, ...args: string[]) => {
    const done = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" })
    assert.equal(done.status, 0, done.stderr)
    return done.stdout.trim()
  }
  git(root, "init", "-q", "-b", "main")
  git(root, "commit", "-q", "--allow-empty", "-m", "a")
  const tree = { path: `${root}-tree`, branch: "flow/x", base: "main" }
  ensureTree(root, tree)
  const lock = git(tree.path, "rev-parse", "--path-format=absolute", "--git-path", "index.lock")
  writeFileSync(lock, "")
  ensureTree(root, tree)
  assert.ok(existsSync(lock))
  utimesSync(lock, new Date(0), new Date(0))
  ensureTree(root, tree)
  assert.ok(!existsSync(lock))
})
