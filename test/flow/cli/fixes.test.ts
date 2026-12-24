import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { test } from "node:test"
import { ASK, MAIN, project, SLOW, stop, until } from "./helpers.ts"

const id = (out: string) => /^(r-\S+)/m.exec(out)![1]!

test("run says once that it is queued", async (t) => {
  // The first run holds the only place until it is cancelled, so no timing decides whether the second waits.
  const p = project(t, { slow: SLOW }, [{ delay_ms: 120_000 }])
  p.write(".flows/config.yaml", "version: 1\nmax_runs: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock, script: mock.json }\n")
  await p.up()
  const first = id(p.cli(["run", "slow", "--detach"]).out)
  await until(() => / running /.test(p.cli(["runs"]).out))
  const second = spawn(process.execPath, [MAIN, "run", "slow"], { cwd: p.root })
  t.after(() => stop(second, "SIGKILL"))
  let out = "", err = ""
  second.stdout.on("data", (chunk) => (out += chunk))
  second.stderr.on("data", (chunk) => (err += chunk))
  const ended = new Promise((resolve) => second.once("close", resolve))
  await until(() => out.includes("queued:"), 60_000)
  // Several more looks at the journal, so that a second line would show.
  await new Promise((resolve) => setTimeout(resolve, 500))
  p.cli(["cancel", first])
  assert.equal(await ended, 0, err)
  assert.equal(out.match(/queued: 1 of 1 runs are active/g)?.length, 1, out)
})

test("decide answers a question of a subflow through its parent", (t) => {
  const outer = "version: 1\nnodes:\n  call: { type: flow, flow: ask }\n"
  const two = "version: 1\nnodes:\n  call: { type: flow, flow: pair }\n"
  const pair = "version: 1\nnodes:\n  one: { type: human, prompt: one }\n  other: { type: human, prompt: other }\n"
  const p = project(t, { ask: ASK, outer, two, pair })
  const run = id(p.cli(["run", "outer"]).out)
  const done = p.cli(["decide", run, "call", "approve"])
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, /ask: approve/)
  assert.match(p.cli(["status", run]).out, /succeeded/)

  const both = id(p.cli(["run", "two"]).out)
  const refused = p.cli(["decide", both, "call", "approve"])
  assert.equal(refused.code, 1)
  assert.match(refused.err, /2 questions wait below call/)
  assert.match(refused.err, /openflow decide r-\S+ one approve/)
  assert.match(refused.err, /openflow decide r-\S+ other approve/)
  assert.match(p.cli(["decide", both, "approve"]).err, /2 questions wait in r-\S+: answer one/)
})

test("doctor fails only for providers in use, list counts one node, a silent exit has no colon", (t) => {
  const p = project(t, { quiet: "version: 1\nnodes:\n  a: { type: script, run: exit 3, sandbox: false }\n" })
  p.write(".flows/config.yaml", "version: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock }\n  absent: { type: command, command: [no-such-bin-openflow] }\n")
  const unused = p.cli(["doctor"])
  assert.equal(unused.code, 0, unused.out)
  assert.match(unused.out, /warn\s+provider\s+absent: .*no flow uses it/)
  assert.match(p.cli(["list"]).out, /quiet\s+1 node$/m)
  const failed = p.cli(["run", "quiet"])
  assert.match(failed.out, /exit code 3$/m)
  p.write(".flows/flows/uses.yaml", "version: 1\nnodes:\n  a: { type: agent, provider: absent, prompt: go }\n")
  const used = p.cli(["doctor"])
  assert.equal(used.code, 1)
  assert.match(used.out, /fail\s+provider\s+absent/)
})

test("test names the line and column of a mistake in a test file", (t) => {
  const p = project(t, { ask: ASK })
  p.write(".flows/tests/ask.yaml", "version: 1\ncases:\n  - name: a\n    expcet: {}\n")
  const out = p.cli(["test"])
  assert.equal(out.code, 1)
  assert.match(out.out, /\.flows\/tests\/ask\.yaml:4:5: error: cases\.0\.expcet: unknown key/)
})

test("a run that only waits for a far date is left to openflow up", (t) => {
  const nap = "version: 1\nnodes:\n  nap: { type: wait, until: '2099-01-02T09:00' }\n  done: { type: set, values: {} }\nedges: [ nap -> done ]\n"
  const p = project(t, { nap, outer: "version: 1\nnodes:\n  call: { type: flow, flow: nap }\n" })
  for (const flow of ["nap", "outer"]) {
    const run = p.cli(["run", flow])
    assert.equal(run.code, 3, run.out + run.err)
    assert.match(run.out, /it waits until 2099-01-02 09:00: `openflow up` carries it on/)
  }
})

test("a run of a flow without outputs prints what its last node made", (t) => {
  const p = project(t, {
    file: "version: 1\nnodes:\n  save: { type: record, action: create, kind: note, fields: { title: Call the bank } }\n",
    say: "version: 1\nnodes:\n  a: { type: set, values: { done: 2 } }\n",
  })
  p.write(".flows/kinds/note.yaml", "version: 1\nprefix: NOTE\nstatuses: [ { id: open } ]\nfields: {}\n")
  assert.match(p.cli(["run", "file"]).out, /^save: NOTE-1 {2}Call the bank$/m)
  assert.match(p.cli(["run", "say"]).out, /^a: \{"done":2\}$/m)
})

test("the mock provider fills each list with as many items as it is told", (t) => {
  const plan = "version: 1\nnodes:\n  plan: { type: agent, provider: mock, prompt: plan, output: { type: object, required: [tasks], properties: { tasks: { type: array, items: { type: string } } } } }\noutputs: { tasks: nodes.plan.output.tasks }\n"
  const p = project(t, { plan })
  assert.match(p.cli(["run", "plan"]).out, /"tasks": \[\]/)
  p.write(".flows/config.yaml", "version: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock, items: 1 }\n")
  assert.match(p.cli(["run", "plan"]).out, /"tasks": \[\n +"mock"\n/)
})
