// The development pack beside the software templates, on a real host with the mock provider, in a real git project.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { MockProvider } from "../../../src/flow/providers/mock.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { listRuns } from "../../../src/flow/run/index.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { settle, until } from "../host/helpers.ts"
import { project } from "./helpers.ts"

const skip = sandboxStatus({ network: "allow" } as never) === "unavailable"

async function open(t: TestContext, tasks: string[][]) {
  const p = project(t)
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: p.dir, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  const cli = async (...args: string[]) => {
    const r = await p.start(...args)
    assert.equal(r.code, 0, r.out + r.err)
  }
  await cli("init", "--provider", "mock")
  await cli("add", "development", "--yes")
  // As the comment in the flow says: the check of the project is written there once.
  p.write(".flows/flows/development-task.yaml", p.read(".flows/flows/development-task.yaml").replace("title: Check command,", "title: Check command, default: test -s work.txt,"))
  p.write("own.txt", "mine\n")
  git("init", "-q", "-b", "main")
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git("config", key!, value!)
  git("add", "-A")
  git("commit", "-qm", "start")
  for (const task of tasks) await cli("record", "new", "task", ...task)

  // The mock provider answers and writes nothing: the work of the builder is done for it.
  const seen: string[] = []
  const { run } = MockProvider.prototype
  t.mock.method(MockProvider.prototype, "run", function (this: MockProvider, ...args: Parameters<typeof run>) {
    const [request] = args
    if (request.node === "build") {
      seen.push(request.prompt)
      writeFileSync(join(request.cwd, "work.txt"), `work ${seen.length}\n`)
    }
    return run.apply(this, args)
  })
  const host = await startHost({ root: p.dir })
  t.after(() => host.close())
  const { engine } = host
  const start = async (flow: string, inputs: Record<string, string> = {}) => {
    const r = await engine.apply({ type: "start", flow, inputs })
    assert.ok(r.ok, JSON.stringify(r))
    return r.run!
  }
  const waiting = (node: string) => engine.needs().filter((need) => need.node === node)
  const answer = async (node: string, choice: string, fields: Record<string, string> = {}) => {
    await until(() => waiting(node).length)
    const need = waiting(node)[0]!
    const r = await engine.apply({ type: "decide", run: need.run, node, choice, note: "", fields })
    assert.ok(r.ok, JSON.stringify(r))
    return need
  }
  const ended = async (id: string) => {
    await until(() => engine.get(id)?.ended_at, 30_000)
    return engine.get(id)!
  }
  const task = (id: string) => listRecords(p.dir, "task").records.find((r) => r.id === id)!
  const runs = (flow: string) => listRuns(p.dir).filter((r) => r.flow === flow)
  return { p, git, engine, seen, start, waiting, answer, ended, task, runs }
}

test("a task is picked twice and built once, merged and done, and the question for the next one comes by itself", { skip }, async (t) => {
  const o = await open(t, [["title=Add work.txt", "done_when=work.txt is there", "--body", "It is missing."], ["title=Change work.txt", "done_when=It says something else"]])
  const both = [await o.start("development-next"), await o.start("development-next")]
  await until(() => o.waiting("ask").length === 2)
  assert.match(o.waiting("ask")[0]!.request.prompt, /- TASK-1 Add work\.txt: normal priority, no due date, on the list since .*\n- TASK-2/)
  await Promise.all(o.waiting("ask").map((need) => o.engine.apply({ type: "decide", run: need.run, node: "ask", choice: "start", note: "", fields: { task: "TASK-1" } })))
  await until(() => o.waiting("approve").length, 60_000)
  assert.equal(o.task("TASK-1").status, "doing")
  await o.answer("approve", "merge")
  const ends = [await o.ended(both[0]!), await o.ended(both[1]!)]
  assert.deepEqual(ends.map((r) => r.outputs!.message).sort(), ["TASK-1 is being built by another run: nothing was started", "TASK-1 is merged and done"])
  assert.equal(o.seen.length, 1)
  assert.match(o.seen[0]!, /Add work\.txt\n+It is missing\.\n+Done when: work\.txt is there\n+Task record: TASK-1/)

  const { status, fields } = o.task("TASK-1")
  const built = o.git("log", "--no-merges", "--format=%H %s", "-1").split(" ")
  assert.equal(built.slice(1).join(" "), "Add work.txt")
  assert.equal(o.p.read("work.txt"), "work 1\n")
  assert.equal(status, "done")
  assert.match(String(fields.done_on), /^\d{4}-\d\d-\d\d$/)
  assert.match(String(fields.result), new RegExp(`^Built by development-task: merged branch flow/\\S+/prepare, commit ${built[0]}$`))
  assert.ok(!fields.waits_for)

  // The next question. Its run is cancelled while the work waits for approval.
  const next = await o.answer("ask", "start", { task: "TASK-2" })
  await until(() => o.waiting("approve").length, 60_000)
  assert.ok((await o.engine.apply({ type: "cancel", run: next.run })).ok)
  await until(() => o.task("TASK-2").status === "blocked")
  const child = /`openflow status (\S+)`/.exec(String(o.task("TASK-2").fields.waits_for))?.[1]
  assert.equal(o.engine.get(child!)?.flow, "development-task")
})

test("a merge that fails leaves the task blocked with its branch, and a task finished by hand asks for nothing", { skip }, async (t) => {
  const title = "Write work.txt so that everybody who opens the project knows at once what is there"
  const o = await open(t, [[`title=${title}`, "done_when=work.txt is there"], ["title=Call the printer", "done_when=They know"]])
  o.p.write("own.txt", "changed and not committed\n")
  const id = await o.start("development-task", { task: "TASK-1" })
  await until(() => o.waiting("approve").length, 60_000)
  await o.answer("approve", "merge")
  assert.equal((await o.ended(id)).outputs!.merged, false)
  const { status, fields } = o.task("TASK-1")
  assert.equal(status, "blocked")
  assert.match(String(fields.waits_for), /uncommitted changes/)
  const branch = /on the branch (\S+)$/.exec(String(fields.waits_for))?.[1]
  assert.equal(o.git("log", "-1", "--format=%s", branch!), "Write work.txt so that everybody who opens the project knows at once …")
  assert.match(o.seen[0]!, new RegExp(`Full title: ${title}`))

  assert.ok((await o.engine.apply({ type: "record", action: "update", kind: "task", id: "TASK-2", status: "done", fields: { result: "They know" } })).ok)
  await settle()
  assert.equal(o.task("TASK-2").status, "done")
  assert.deepEqual(o.runs("development-next"), [])
})

test("without build-task, adding the pack says what it needs and which command writes it", async (t) => {
  const p = project(t)
  const start = await p.start("init", "--pack", "development", "--provider", "mock")
  assert.equal(start.code, 0, start.err)
  assert.match(start.out, /needs the flows `build-task` and `release`.*run `openflow init --template build-task` or `--template release`/)
  assert.match(start.err, /development-task\.yaml:\d+:\d+: error: nodes\.build\.flow: unknown subflow "build-task"/)
  const run = await p.start("run", "development-next")
  assert.equal(run.code, 0, run.out + run.err)
  for (const template of ["build-task", "release"]) assert.equal((await p.start("init", "--template", template)).code, 0)
  const valid = await p.start("validate")
  assert.equal(valid.code, 0, valid.out + valid.err)
})
