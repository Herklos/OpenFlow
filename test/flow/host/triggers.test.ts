import assert from "node:assert/strict"
import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { commitWarnings } from "../../../src/flow/def/auto/warnings.ts"
import { loadConfig, loadFlows, parseFlow } from "../../../src/flow/def/index.ts"
import { verifyRun } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { project, run, settle, until } from "./helpers.ts"

const SOURCE = `version: 1
inputs:
  n: { type: string, default: one }
nodes:
  a: { type: set, values: { x: "{{ inputs.n }}" } }
outputs:
  x: nodes.a.output.x
`
const after = (trigger: string) => `version: 1
inputs:
  from: { type: string, required: true }
  seen: { type: json }
nodes:
  a: { type: set, values: { x: "{{ inputs.from }}" } }
triggers:
  - ${trigger}
`
const AFTER = after(`{ type: flow, flow: source, when: "run.outputs.x != 'skip'", inputs: { from: "{{ run.id }}", seen: "{{ run.outputs }}" } }`)

test("a flow trigger starts once per ended run, with its cause, also across a restart", async (t) => {
  const p = project(t, { source: SOURCE })
  let host = await p.host()
  const old = await run(host, "source")
  await host.close()

  p.write(".flows/flows/next.yaml", AFTER)
  host = await p.host()
  const skipped = await run(host, "source", { n: "skip" })
  const done = await run(host, "source", { n: "two" })
  await until(() => p.runs("next")[0]?.status === "succeeded")
  await settle()
  const [started, ...more] = p.runs("next")
  assert.equal(more.length, 0, `${old.id} ran before the trigger was seen and ${skipped.id} did not match`)
  assert.equal(started!.trigger, "flow")
  assert.deepEqual(started!.cause, { run: done.id, depth: 1 })
  assert.deepEqual(started!.inputs, { from: done.id, seen: { x: "two" } })
  assert.match(started!.id, /^r-\d{8}-\d{6}-[0-9a-f]{8}$/)
  assert.ok(verifyRun(p.root, started!.id).ok)

  await host.close()
  await p.host()
  await settle()
  assert.equal(p.runs("next").length, 1)
})

test("a host of one run starts nothing; the next one starts what became due", async (t) => {
  const p = project(t, { source: SOURCE, next: AFTER })
  const single = await p.host({ schedule: false })
  const done = await run(single, "source")
  await settle()
  assert.equal(p.runs("next").length, 0)
  await single.close()
  await p.host()
  await until(() => p.runs("next").length === 1)
  assert.equal(p.runs("next")[0]!.cause!.run, done.id)
})

test("a start written down before the host died happens exactly once", async (t) => {
  const p = project(t, { source: SOURCE, next: AFTER })
  let host = await p.host()
  await run(host, "source")
  await until(() => p.runs("next")[0]?.status === "succeeded")
  await host.close()
  const file = join(p.root, ".flows", "state", "watch.json")
  const first = p.runs("next")[0]!
  const state = JSON.parse(readFileSync(file, "utf8")) as { pending: Record<string, unknown> }
  const firing = { flow: "next", run: first.id, inputs: first.inputs, trigger: "flow", cause: first.cause }
  state.pending[first.id] = firing
  p.write(".flows/state/watch.json", JSON.stringify(state))

  host = await p.host()
  await until(() => Object.keys(JSON.parse(readFileSync(file, "utf8")).pending).length === 0)
  assert.equal(p.runs("next").length, 1, "already started: a repeat is harmless")
  await host.close()

  // Died after writing it down and before starting.
  rmSync(join(p.root, ".flows", "runs", first.id), { recursive: true })
  p.write(".flows/state/watch.json", JSON.stringify(state))
  await p.host()
  await until(() => p.runs("next").length === 1)
  assert.equal(p.runs("next")[0]!.id, first.id)
})

test("on: failed and finished, and a chain stops at eight", async (t) => {
  const p = project(t, {
    broken: "version: 1\nnodes:\n  a: { type: script, run: 'exit 1', sandbox: false }\n",
    onfail: after(`{ type: flow, flows: [broken], on: failed, inputs: { from: "{{ run.error.code }}" } }`),
    onok: after(`{ type: flow, flows: [broken], inputs: { from: x } }`),
    any: after(`{ type: flow, flows: [broken], on: finished, inputs: { from: "{{ run.status }}" } }`),
    again: "version: 1\nnodes:\n  a: { type: set, values: {} }\ntriggers:\n  - { type: flow, flow: again }\n",
  })
  const host = await p.host()
  await run(host, "broken")
  await run(host, "again")
  await until(() => p.logs.some((line) => line.includes("more than 8")), 20_000)
  await until(() => p.runs("onfail").length === 1 && p.runs("any").length === 1)
  assert.equal(p.runs("any")[0]!.inputs.from, "failed")
  assert.equal(p.runs("onok").length, 0)
  assert.deepEqual(p.runs("again").map((r) => r.cause?.depth ?? 0).sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8])
})

test("a value that turns out wrong is logged and the host goes on", async (t) => {
  const p = project(t, {
    source: SOURCE,
    typed: "version: 1\ninputs:\n  n: { type: number, required: true }\nnodes:\n  a: { type: set, values: {} }\ntriggers:\n  - { type: flow, flow: source, inputs: { n: '{{ run.outputs.x }}' } }\n",
  })
  const host = await p.host()
  await run(host, "source", { n: "nine" })
  await until(() => p.logs.some((line) => line.includes("trigger of typed") && line.includes("expected number")))
  assert.equal(p.runs("typed").length, 0)
  await run(host, "source", { n: "9" })
  await until(() => p.runs("typed").length === 1)
})

test("flow and git triggers are checked when the flow loads", (t) => {
  const bad: [string, RegExp][] = [
    ["{ type: flow }", /exactly one of `flow` and `flows`/],
    ["{ type: flow, flow: x, on: done }", /one of succeeded, failed, finished/],
    ["{ type: flow, flow: x, inputs: { from: a, nope: 1 } }", /unknown input/],
    ["{ type: flow, flow: x }", /is required/],
    ["{ type: flow, flow: x, inputs: { from: '{{ inputs.from }}' } }", /sees only `run`/],
    ["{ type: flow, flow: x, inputs: { from: a }, when: 'run.cost > 1' }", /run has no "cost"/],
    ["{ type: git, inputs: { from: '{{ run.id }}' } }", /sees only `git`/],
    ["{ type: git, branch: '--all', inputs: { from: a } }", /not a branch name/],
    ["{ type: git, paths: [], inputs: { from: a } }", /non-empty list/],
    ["{ type: git, on: failed, inputs: { from: a } }", /unknown key/],
    ["{ type: cron }", /schedule, flow, git, files, webhook, poll, occurrence or record/],
  ]
  const context = { root: "/tmp", config: loadConfig("/nowhere").config }
  for (const [trigger, message] of bad) {
    const found = parseFlow(after(trigger), "next", context).problems.map((x) => x.message).join("; ")
    assert.match(found, message, trigger)
  }
  const p = project(t, { next: after("{ type: flow, flow: gone, inputs: { from: a } }") })
  assert.match(loadFlows(p.root, loadConfig(p.root).config)[0]!.problems[0]!.message, /unknown flow "gone"/)
})

test("a git trigger records the first commit, then follows matching changes, rewrites included", async (t) => {
  const flow = "version: 1\ninputs:\n  from: { type: json }\nnodes:\n  a: { type: set, values: {} }\ntriggers:\n"
    + "  - { type: git, branch: work, paths: ['src/**/*.ts'], inputs: { from: { before: '{{ git.before }}', after: '{{ git.after }}', branch: '{{ git.branch }}' } } }\n"
  const p = project(t, { build: flow, any: flow.replace("paths: ['src/**/*.ts'], ", "") })
  p.git("init", "-q", "-b", "main")
  const commit = (path: string, text = path) => {
    p.write(path, text)
    p.git("add", path)
    p.git("commit", "-q", "-m", path)
    return p.git("rev-parse", "HEAD")
  }
  commit("README")
  let host = await p.host()
  await settle()
  assert.equal(p.runs("build").length, 0, "the branch does not exist yet")

  p.git("checkout", "-q", "-b", "work")
  const base = p.git("rev-parse", "HEAD")
  await settle()
  assert.equal(p.runs("any").length, 0, "first sight")

  const docs = commit("docs/a.md")
  await until(() => p.runs("any").length === 1)
  assert.equal(p.runs("build").length, 0)
  const code = commit("src/a/b.ts")
  await until(() => p.runs("build").length === 1)
  assert.deepEqual(p.runs("build")[0]!.inputs.from, { before: docs, after: code, branch: "work" })
  assert.equal(p.runs("build")[0]!.trigger, "git")

  // Moved while no host runs, by force, to a history without the file.
  await host.close()
  p.git("reset", "-q", "--hard", base)
  host = await p.host()
  await until(() => p.runs("build").length === 2)
  assert.equal((p.runs("build")[1]!.inputs.from as Record<string, Json>).after, base)
  await host.close()
  await p.host()
  await settle()
  assert.equal(p.runs("build").length, 2)
})

test("validate warns about a git trigger on a flow that commits, unless it names paths", (t) => {
  const p = project(t, {
    saves: "version: 1\nnodes:\n  a: { type: script, run: 'sh \"$OPENFLOW_ROOT/.flows/scripts/save.sh\"' }\n",
    loop: "version: 1\nnodes:\n  a: { type: flow, flow: saves }\ntriggers:\n  - { type: git }\n",
    fine: "version: 1\nnodes:\n  a: { type: flow, flow: saves }\ntriggers:\n  - { type: git, paths: ['src/**'] }\n",
    reads: "version: 1\nnodes:\n  a: { type: script, run: 'git merge-base HEAD main' }\ntriggers:\n  - { type: git }\n",
  })
  p.write(".flows/scripts/save.sh", "git add -A\ngit commit -q -m x\n")
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  const warned = flows.filter((flow) => commitWarnings(p.root, flows, flow).length).map((flow) => flow.name)
  assert.deepEqual(warned, ["loop"])
})

test("the commented hand-off in spec-change loads once switched on", (t) => {
  const template = (name: string) => readFileSync(new URL(`../../../templates/flows/flows/${name}.yaml`, import.meta.url), "utf8")
  const source = template("spec-change")
  const block = source.slice(source.indexOf("# triggers:")).replace(/^# ?/gm, "")
  const context = { root: "/tmp", config: loadConfig("/nowhere").config }
  const parsed = parseFlow("version: 1\ninputs:\n  request: { type: string, required: true }\nnodes:\n  a: { type: set, values: {} }\n" + block, "spec-change", context)
  assert.deepEqual(parsed.problems, [])
  assert.equal(parsed.def!.triggers[0]!.type, "flow")
})
