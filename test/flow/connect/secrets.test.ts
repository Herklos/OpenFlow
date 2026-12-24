import assert from "node:assert/strict"
import { test } from "node:test"
import { byteMask, mask, maskData, register, streamMask } from "../../../src/flow/connect/mask.ts"
import { parseEnvFile } from "../../../src/flow/connect/secrets.ts"
import { buildUrl, renderUrl } from "../../../src/flow/connect/template.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { project } from "../run/helpers.ts"
import { absent } from "./helpers.ts"

const SECRET = 'pa"ss\\wörd/+=42'

test("a value is masked as it is, escaped, encoded and split over two chunks", () => {
  register(SECRET)
  const forms = [SECRET, JSON.stringify({ t: SECRET }), JSON.stringify(JSON.stringify(SECRET)), Buffer.from(`user:${SECRET}`).toString("base64"), encodeURIComponent(SECRET)]
  for (const form of forms) absent(mask(`a ${form} b`), SECRET)
  assert.deepEqual(maskData({ [SECRET]: [SECRET, 1] }), { "***": ["***", 1] })
  const bytes = Buffer.from(`before ${SECRET} after`)
  for (let cut = 1; cut < bytes.length; cut++) {
    const stream = byteMask()
    const out = Buffer.concat([stream.push(bytes.subarray(0, cut)), stream.push(bytes.subarray(cut)), stream.flush()])
    assert.equal(out.toString("utf8"), "before *** after", `cut at ${cut}`)
  }
  const text = streamMask()
  assert.equal(text.push("x pa") + text.push("y") + text.flush(), "x pay")
})

test("secrets.env lines", () => {
  assert.deepEqual(parseEnvFile('# no\nexport A=1=2\nB="two words"\n  C = \'x\'\r\n'), { A: "1=2", B: "two words", C: "x" })
})

test("a secret is readable only where the request is built, and writes are warned about", () => {
  const made = project({
    ok: `version: 1
nodes:
  get: { type: http, connection: api, url: /a, query: { k: "\${{ secret.key }}" } }
  send: { type: http, connection: api, method: post, url: /a, body: { n: 1 } }
  note: { type: tool, connection: notes, tool: add, arguments: {} }
edges: [ get -> send -> note ]
`,
    bad: `version: 1
nodes:
  a: { type: set, values: { k: "{{ secret.key }}" } }
  b: { type: http, connection: api, url: /a, body: "{{ secret.key }}", method: POST }
  c: { type: http, url: "{{ inputs.u }}", headers: { a: "{{ secret.key }}" } }
  d: { type: http, connection: notes, url: /a, headers: { a: "{{ upper(secret.key) }}", b: "{{ secret.none }}" } }
inputs: { u: { type: string } }
`,
  }, `secrets: { key: { env: NOT_SET_ANYWHERE } }
connections:
  api: { type: http, base_url: "https://example.test/v1", headers: { authorization: "Bearer \${{ secret.key }}" } }
  notes: { type: mcp, url: "https://example.test/mcp" }
`)
  const config = loadConfig(made.root)
  assert.deepEqual(config.problems, [])
  const flows = Object.fromEntries(loadFlows(made.root, config.config).map((f) => [f.name, f]))
  assert.deepEqual(flows.ok!.problems.map((p) => [p.severity, p.path]), [["warning", "nodes.send"], ["warning", "nodes.note"]])
  assert.deepEqual(flows.ok!.def!.nodes.map((n) => n.on_interrupt), ["rerun", "ask", "ask"])
  const errors = flows.bad!.problems.filter((p) => p.severity === "error").map((p) => p.path)
  for (const path of ["nodes.a.values.k", "nodes.b.body", "nodes.c.url", "nodes.d.connection", "nodes.d.headers.a", "nodes.d.headers.b"]) assert.ok(errors.includes(path), path)
})

test("a templated url cannot leave its connection", () => {
  const base = "https://example.test/api"
  const to = (value: string, template = "/t/{{ inputs.v }}") => buildUrl(renderUrl(template, { inputs: { v: value } }), base).href
  assert.equal(to("a b/c?d#e"), "https://example.test/api/t/a%20b%2Fc%3Fd%23e")
  assert.equal(to("x@evil.test"), "https://example.test/api/t/x%40evil.test")
  assert.throws(() => to(".."), /segments/)
  for (const value of ["//evil.test", "https://evil.test/", "@evil.test", "\\\\evil.test", "/a/../b", "/%2e%2e/b", "http://example.test/api"]) {
    assert.throws(() => to(value, "{{ inputs.v }}"), { code: "bad_url" }, value)
  }
})

test("the value behind a notify secret_env is masked too", () => {
  process.env.NOTIFY_MASK_TEST = "notify-signing-value-123"
  const made = project({}, `notify:\n  - { on: [needs], url: "http://127.0.0.1:1/x", secret_env: NOTIFY_MASK_TEST }\n`)
  loadConfig(made.root)
  assert.equal(mask("sent with notify-signing-value-123."), "sent with ***.")
})
