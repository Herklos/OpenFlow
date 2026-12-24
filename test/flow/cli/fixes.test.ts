import assert from "node:assert/strict"
import { test } from "node:test"
import { ASK, project, SLOW, until } from "./helpers.ts"

const id = (out: string) => /^(r-\S+)/m.exec(out)![1]!

test("run says once that it is queued", async (t) => {
  const p = project(t, { slow: SLOW }, [{ delay_ms: 3000 }])
  p.write(".flows/config.yaml", "version: 1\nmax_runs: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock, script: mock.json }\n")
  await p.up()
  p.cli(["run", "slow", "--detach"])
  await until(() => / running /.test(p.cli(["runs"]).out))
  const second = p.cli(["run", "slow"])
  assert.equal(second.code, 0, second.err)
  assert.equal(second.out.match(/queued: 1 of 1 runs are active/g)?.length, 1, second.out)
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
