// A merge that meets a stop, another merge, or somebody at work in the same checkout: merge.sh, and the step of the
// flow maker that does the same. What nobody reviewed never gets into the base branch, and nobody loses anything.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { chmodSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { sandboxUsable } from "../../../src/sandbox.ts"
import { open, repo, type Repo } from "./helpers.ts"

const SCRIPTS = join(import.meta.dirname, "../../../templates")
const KINDS = {
  "merge.sh": ["sh", join(SCRIPTS, "flows/scripts/merge.sh")],
  "flow-maker.mjs": [process.execPath, join(SCRIPTS, "packs/flow-maker/scripts/flow-maker.mjs"), "merge"],
}
type Kind = keyof typeof KINDS
type Env = Record<string, string>

const lockOf = (p: Repo) => join(p.root, ".git/openflow-merge.lock")
const envOf = (p: Repo, env: Env) => ({ ...process.env, OPENFLOW_ROOT: p.root, OPENFLOW_RUN: "r-one", OPENFLOW_NODE: "merge", ...env })
function merge(kind: Kind, p: Repo, env: Env) {
  const [bin, ...args] = KINDS[kind]
  const r = spawnSync(bin!, args, { cwd: p.root, encoding: "utf8", env: envOf(p, env) })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
function start(kind: Kind, p: Repo, env: Env) {
  const [bin, ...args] = KINDS[kind]
  const child = spawn(bin!, args, { cwd: p.root, detached: true, env: envOf(p, env) })
  let err = ""
  child.stderr.on("data", (part) => err += part)
  return { child, ended: new Promise<{ code: number | null; err: string }>((resolve) => child.on("close", (code) => resolve({ code, err }))) }
}
async function until(check: () => boolean) {
  for (let i = 0; i < 400 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 25))
  assert.ok(check())
}

/** Work on a branch of its own, and a base branch that has gone on, unless it stands still. */
function ready(kind: Kind, still = false) {
  const p = repo()
  const env = { BASE: "main", COMMIT: work(p, kind, "work") }
  if (still) return { p, env }
  p.write("other.txt", "other\n")
  p.git("add", "-A")
  p.git("commit", "-qm", "other")
  return { p, env }
}
/** merge.sh refuses changes under .flows/, and the flow maker merges nothing else. */
const fileOf = (kind: Kind, name = "work") => (kind === "merge.sh" ? `${name}.txt` : `.flows/prompts/${name}.md`)
function work(p: Repo, kind: Kind, name: string) {
  p.git("checkout", "-qb", name)
  p.write(fileOf(kind, name), "new\n")
  p.git("add", "-A")
  p.git("commit", "-qm", name)
  const commit = p.git("rev-parse", "HEAD")
  p.git("checkout", "-q", "main")
  return commit
}
/** The files are there and staged, the commit is not: what a power cut in a slow hook leaves. */
function cutOff(kind: Kind, still = false) {
  const { p, env } = ready(kind, still)
  p.git("merge", "-q", "--no-commit", "--no-ff", env.COMMIT)
  symlinkSync("r-one.merge", lockOf(p))
  return { p, env }
}
const inBase = (p: Repo, commit: string) => spawnSync("git", ["merge-base", "--is-ancestor", commit, "refs/heads/main"], { cwd: p.root }).status === 0
const free = (p: Repo) => { try { lstatSync(lockOf(p)); return false } catch { return true } }

/** A hook that marks that it runs and then takes its time, so that something can happen in the middle of a merge. */
function slowHook(p: Repo, then = "sleep 30") {
  p.write(".git/hooks/pre-merge-commit", `#!/bin/sh\n: >"$(git rev-parse --git-common-dir)/hook-runs"\n${then}\n`)
  chmodSync(join(p.root, ".git/hooks/pre-merge-commit"), 0o755)
  return { runs: () => { try { lstatSync(join(p.root, ".git/hook-runs")); return true } catch { return false } }, off: () => rmSync(join(p.root, ".git/hooks/pre-merge-commit")) }
}

for (const kind of Object.keys(KINDS) as Kind[]) describe(`${kind}, a merge`, { concurrency: true }, () => {
  test("goes on after a stop that left its files and no commit", () => {
    for (const [state, still] of [["open", false], ["files only", false], ["files only", true], ["open", true]] as const) {
      const { p, env } = cutOff(kind, still)
      if (state === "files only") rmSync(join(p.root, ".git/MERGE_HEAD"))
      // git commit runs this hook and git merge does not: what it adds was reviewed by nobody.
      p.write(".git/hooks/pre-commit", "#!/bin/sh\necho more >>README.md; git add README.md\n")
      chmodSync(join(p.root, ".git/hooks/pre-commit"), 0o755)
      p.write(".git/openflow-merge.index.lock", "")
      const done = merge(kind, p, env)
      assert.equal(done.code, 0, `${state}: ${done.err}`)
      assert.ok(inBase(p, env.COMMIT) && free(p))
      assert.equal(p.git("rev-parse", "HEAD^2"), env.COMMIT)
      assert.equal(p.git("status", "--porcelain"), "")
    }
  })

  test("that is killed at work is ended by the same step, and by no other run", async () => {
    const { p, env } = ready(kind)
    const hook = slowHook(p)
    const first = start(kind, p, env)
    await until(hook.runs)
    assert.equal(readlinkSync(lockOf(p)), "r-one.merge")
    process.kill(-first.child.pid!, "SIGKILL")
    await first.ended
    hook.off()
    const other = start(kind, p, { ...env, OPENFLOW_RUN: "r-two" })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.equal(readlinkSync(lockOf(p)), "r-one.merge", "another run waits")
    assert.ok(!inBase(p, env.COMMIT))
    const again = merge(kind, p, env)
    assert.equal(again.code, 0, again.err)
    assert.equal((await other.ended).code, 0, "and finds the work merged")
    assert.equal(p.git("rev-list", "--count", "--merges", "HEAD"), "1")
    assert.ok(free(p))
  })

  test("waits for another one at work, and both reach the base branch", async () => {
    const { p, env } = ready(kind)
    const second = work(p, kind, "second")
    const hook = slowHook(p, "sleep 1")
    const one = start(kind, p, env)
    await until(hook.runs)
    const two = start(kind, p, { ...env, OPENFLOW_RUN: "r-two", COMMIT: second })
    for (const { code, err } of [await one.ended, await two.ended]) assert.equal(code, 0, err)
    assert.ok(inBase(p, env.COMMIT) && inBase(p, second) && free(p))
  })

  test("leaves alone what somebody else staged, and a merge that is not its own", () => {
    const { p, env } = cutOff(kind)
    p.write("mine.txt", "mine\n")
    p.git("add", "mine.txt")
    assert.match(merge(kind, p, env).err, /there is more in it/)
    assert.equal(p.read("mine.txt"), "mine\n")
    p.git("merge", "--abort")
    const mine = ready(kind)
    mine.p.git("branch", "theirs", work(mine.p, kind, "theirs-work"))
    mine.p.git("merge", "-q", "--no-commit", "--no-ff", "-s", "ours", "theirs")
    assert.match(merge(kind, mine.p, mine.env).err, /another merge is open/)
    assert.equal(mine.p.git("rev-parse", "MERGE_HEAD"), mine.p.git("rev-parse", "theirs"))
    assert.ok(!inBase(mine.p, mine.env.COMMIT) && free(mine.p))
  })

  test("is reported only when the base branch has the commit", () => {
    const { p, env } = ready(kind)
    p.git("config", "branch.main.mergeOptions", "--no-commit")
    const done = merge(kind, p, env)
    assert.equal(done.code, 0, done.err)
    assert.ok(inBase(p, env.COMMIT), "also with a setting that keeps git from making the commit")
    const gone = ready(kind)
    gone.p.git("branch", "-m", "main", "trunk")
    assert.match(merge(kind, gone.p, gone.env).err, /there is no branch 'main'/)
    assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", gone.env.COMMIT, "trunk"], { cwd: gone.p.root }).status, 1)
  })

  test("takes in no staged change of a submodule that git was told not to mention", () => {
    const { p, env } = ready(kind)
    const [first, second] = [p.git("rev-parse", "HEAD"), p.git("rev-parse", "HEAD^")]
    p.write(".gitmodules", '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = all\n')
    p.git("add", ".gitmodules")
    p.git("update-index", "--add", "--cacheinfo", `160000,${first},sub`)
    p.git("commit", "-qm", "a submodule")
    p.git("update-index", "--cacheinfo", `160000,${second},sub`)
    assert.equal(merge(kind, p, env).code, 1)
    assert.ok(p.git("ls-tree", "HEAD", "sub").includes(first))
  })

  test("does not write over a file that git ignores", () => {
    const { p, env } = ready(kind)
    p.write(".git/info/exclude", `${fileOf(kind)}\n`)
    p.write(fileOf(kind), "my own\n")
    assert.match(merge(kind, p, env).err, /move yours away/)
    assert.equal(p.read(fileOf(kind)), "my own\n")
  })

  test("does not put a folder in the place of an ignored file", () => {
    const [mine, brings] = kind === "merge.sh" ? ["dd", "dd/x.txt"] : [".flows/skills/dd", ".flows/skills/dd/SKILL.md"]
    const p = repo()
    p.git("checkout", "-qb", "work")
    p.write(brings!, "theirs\n")
    p.git("add", "-A")
    p.git("commit", "-qm", "work")
    const env = { BASE: "main", COMMIT: p.git("rev-parse", "HEAD") }
    p.git("checkout", "-q", "main")
    rmSync(join(p.root, mine!), { recursive: true, force: true })
    p.write(".git/info/exclude", `${mine}\n`)
    p.write(mine!, "my own\n")
    assert.match(merge(kind, p, env).err, /move yours away/)
    assert.equal(p.read(mine!), "my own\n")
  })

  test("says what a git that was cut off left behind, and does not call it a conflict", () => {
    const { p, env } = ready(kind)
    p.write(".git/index.lock", "")
    const refused = merge(kind, p, env)
    assert.equal(refused.code, 1)
    assert.match(refused.err, /a git was cut off, or is still at work[^]*not yours to commit/)
    assert.ok(free(p))
  })

  test("that was cut off still asks the hook of a merge", () => {
    const { p, env } = cutOff(kind)
    slowHook(p, "echo not today >&2; exit 1")
    assert.match(merge(kind, p, env).err, /refuses it now[^]*not today/)
    assert.ok(!inBase(p, env.COMMIT) && free(p))
  })

  test("that a hook refuses says so, and is undone", () => {
    const { p, env } = ready(kind)
    slowHook(p, "echo not today >&2; exit 1")
    const refused = merge(kind, p, env)
    assert.equal(refused.code, 1)
    assert.match(refused.err, /not today/)
    assert.doesNotMatch(refused.err, /conflicts/)
    assert.equal(p.git("status", "--porcelain"), "")
  })
})

test("merge.sh: an ignored file is safe from a renamed one, a folder of its name and an odd name", () => {
  for (const [mine, brings, from] of [["kept.txt", "kept.txt", "README.md"], ["dd", "dd/x.txt", undefined], ['a"b', 'a"b', undefined]] as const) {
    const p = repo()
    p.git("checkout", "-qb", "work")
    if (from) p.git("mv", from, brings)
    else p.write(brings, "theirs\n")
    p.git("add", "-A")
    p.git("commit", "-qm", "work")
    const env = { BASE: "main", COMMIT: p.git("rev-parse", "HEAD") }
    p.git("checkout", "-q", "main")
    if (mine === "dd") rmSync(join(p.root, "dd"), { recursive: true, force: true })
    p.write(".git/info/exclude", `${mine}\n`)
    p.write(mine, "my own\n")
    assert.match(merge("merge.sh", p, env).err, /move yours away/, mine)
    assert.equal(p.read(mine), "my own\n")
  }
})

test("a run that is cancelled in the middle of a merge does not keep the lock from the others", async () => {
  for (const sandbox of sandboxUsable() ? [true, false] : [false]) {
    const { p, env } = ready("merge.sh")
    const hook = slowHook(p)
    p.write(".flows/flows/just-merge.yaml", `version: 1\nnodes:\n  merge: { type: script, file: merge.sh, sandbox: ${sandbox}, on_interrupt: rerun, env: { BASE: main, COMMIT: ${env.COMMIT} } }\n`)
    const flow = await open(p)
    const started = await flow.engine.apply({ type: "start", flow: "just-merge", inputs: {} })
    assert.ok(started.ok, JSON.stringify(started))
    const run = started.run!
    await until(hook.runs)
    assert.equal(readlinkSync(lockOf(p)), `${run}.merge`)
    await flow.engine.apply({ type: "cancel", run })
    await until(() => free(p))
    await flow.engine.close()
  }
  // A host that is stopped comes back, and so does the run: its lock stays, or another merge would meet its files.
  const { p: again, env } = ready("merge.sh")
  const hook = slowHook(again)
  again.write(".flows/flows/just-merge.yaml", `version: 1\nnodes:\n  merge: { type: script, file: merge.sh, on_interrupt: rerun, sandbox: false, env: { BASE: main, COMMIT: ${env.COMMIT} } }\n`)
  const before = await open(again)
  const begun = await before.engine.apply({ type: "start", flow: "just-merge", inputs: {} })
  assert.ok(begun.ok)
  await until(hook.runs)
  await before.engine.close()
  assert.equal(readlinkSync(lockOf(again)), `${begun.run}.merge`)
  hook.off()
  const after = await open(again)
  await after.engine.idle(begun.run!)
  assert.equal(after.engine.get(begun.run!)!.status, "succeeded")
  assert.ok(inBase(again, env.COMMIT) && free(again))
  await after.engine.close()

  // After a crash of the host nothing of the run is at work, and a person gives it up.
  const p = repo()
  p.write(".flows/flows/just-ask.yaml", "version: 1\nnodes:\n  ask: { type: human, prompt: Go on?, options: [ { id: yes } ] }\n  then: { type: script, run: ':' }\nedges: [ ask -> then ]\n")
  const flow = await open(p)
  const [one, two] = [await flow.engine.apply({ type: "start", flow: "just-ask", inputs: {} }), await flow.engine.apply({ type: "start", flow: "just-ask", inputs: {} })]
  assert.ok(one.ok && two.ok)
  await flow.engine.idle(one.run!)
  symlinkSync(`${one.run}.merge`, lockOf(p))
  await flow.engine.apply({ type: "cancel", run: two.run! })
  assert.ok(!free(p), "not that of another run")
  await flow.engine.apply({ type: "cancel", run: one.run! })
  await until(() => free(p))
})

test("merge.sh: the lock of an earlier OpenFlow is a folder, and holds too", async () => {
  const { p, env } = ready("merge.sh")
  mkdirSync(lockOf(p))
  const waits = start("merge.sh", p, env)
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.ok(!inBase(p, env.COMMIT))
  assert.deepEqual(p.list(".git/openflow-merge.lock"), [])
  rmSync(lockOf(p), { recursive: true })
  assert.equal((await waits.ended).code, 0)
})

test("merge.sh: a commit that comes into the base branch during the merge is not joined with unchecked work", () => {
  const p = repo()
  const env = { BASE: "main", CATCH_UP: "true", COMMIT: work(p, "merge.sh", "work") }
  // git has looked at HEAD only after this: the wrapper commits first, as somebody at work in the checkout could.
  p.write("../bin/git", `#!/bin/sh\nreal=${spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim()}\nif [ "$1 $5" = "-c merge" ]; then echo late >late.txt; $real add late.txt; $real commit -qm late; fi\nexec $real "$@"\n`)
  chmodSync(join(p.base, "bin/git"), 0o755)
  const moved = merge("merge.sh", p, { ...env, PATH: `${join(p.base, "bin")}:${process.env.PATH}` })
  assert.equal(moved.code, 5, moved.err)
  assert.equal(moved.out.trim(), p.git("rev-parse", "HEAD"), "only the commit, as catch-up.mjs reads it")
  assert.equal(p.git("log", "-1", "--format=%s"), "late")
  assert.ok(!inBase(p, env.COMMIT))
  assert.equal(p.git("status", "--porcelain"), "")
})
