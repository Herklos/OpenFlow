import assert from "node:assert/strict"
import { test } from "node:test"
import { project as served } from "../cli/helpers.ts"
import { handleRead } from "../../../src/flow/web/reads.ts"
import { absent, FAKE } from "./helpers.ts"

const TOKEN = "cli-token-4815162342"
const CONFIG = `version: 1
providers: { mock: { type: mock } }
secrets: { key: { env: CLI_TEST_TOKEN }, other: { env: CLI_TEST_UNSET } }
connections:
  notes: { type: mcp, command: ["${process.execPath}", "${FAKE}"], env: { TOKEN: "\${{ secret.key }}" } }
  api: { type: http, base_url: "http://127.0.0.1:1", headers: { authorization: "\${{ secret.other }}" } }
`
const FLOW = `version: 1
nodes:
  get: { type: http, connection: api, url: /tickets, query: { q: "{{ inputs.q }}" } }
  note: { type: tool, connection: notes, tool: add_note, arguments: { title: "{{ nodes.get.output.body.title }}" } }
edges: [ get -> note ]
inputs: { q: { type: string, default: x } }
`
const CASES = `version: 1
cases:
  - name: stubbed
    nodes:
      get: { output: { body: { title: T } } }
    expect: { status: succeeded, path: [ get, note ] }
`

test("connections, call, doctor and test from the command line", (t) => {
  const made = served(t, { f: FLOW })
  made.write(".flows/config.yaml", CONFIG)
  made.write(".flows/tests/f.yaml", CASES)
  const env = { CLI_TEST_TOKEN: TOKEN }

  const list = made.cli(["connections"], env)
  assert.equal(list.code, 0, list.err)
  assert.match(list.out, /notes +mcp +unchecked/)
  assert.match(list.out, /secret "other" is not set: put CLI_TEST_UNSET/)

  const tools = made.cli(["connections", "tools", "notes"], env)
  assert.match(tools.out, /echo +\[read\][\s\S]*text: string \(required\)[\s\S]*add_note +\[write\]/, tools.err)
  const reached = made.cli(["connections", "test"], env)
  assert.equal(reached.code, 1)
  assert.match(reached.out, /ok +notes: revision 2026-07-28, 7 tools\nfail +api: secret "other"/)

  const read = made.cli(["call", "notes", "echo", "text=12", "n=12"], env)
  assert.deepEqual(JSON.parse(read.out), { args: { text: "12", n: 12 } }, read.err)
  const write = made.cli(["call", "notes", "add_note", "title=a"], env)
  assert.equal(write.code, 1)
  assert.match(write.err, /--write/)
  assert.equal(made.cli(["call", "notes", "add_note", "title=a", "--write"], env).code, 0)
  const broken = made.cli(["call", "notes", "broken"], env)
  assert.equal(broken.code, 1)

  const doctor = made.cli(["doctor"], env)
  assert.match(doctor.out, /warn +secrets +"other" is not set/)
  const tested = made.cli(["test"], env)
  assert.equal(tested.code, 0, tested.out + tested.err)
  for (const one of [list, tools, reached, broken, doctor, tested]) absent(one.out + one.err, TOKEN)
})

test("GET /api/flow/connections names what is missing and never a value", async (t) => {
  const made = served(t, {})
  made.write(".flows/config.yaml", CONFIG)
  made.write(".flows/secrets.env", `CLI_TEST_TOKEN=${TOKEN}\n`)
  const reply = await handleRead({ root: made.root } as Parameters<typeof handleRead>[0], ["connections"], new URLSearchParams())
  const body = JSON.stringify(reply)
  absent(body, TOKEN)
  assert.match(body, /"name":"notes","type":"mcp".*"state":"unchecked".*"secret":"other","env":"CLI_TEST_UNSET"/)
})
