import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { mkdirSync, symlinkSync, writeFileSync, appendFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { settled, type Settling } from "../../../src/flow/host/triggers/files.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { CONFIG, project, settle, until } from "../host/helpers.ts"

test("a file is taken once it holds still; dot files and links out never", (t) => {
  const p = project(t, {})
  const seen: Record<string, string> = {}
  const settling: Settling = new Map()
  const look = (now: number, changes = false) => settled(p.root, ["inbox/**"], changes, seen, settling, now).ready.map((f) => f.path)
  p.write("inbox/a.txt", "one")
  p.write("inbox/.hidden", "no")
  p.write("outside.txt", "no")
  writeFileSync(join(p.root, "..", "secret.txt"), "no")
  symlinkSync(join(p.root, "..", "secret.txt"), join(p.root, "inbox", "leak.txt"))
  assert.deepEqual(look(0), [])
  appendFileSync(join(p.root, "inbox/a.txt"), " two")
  assert.deepEqual(look(1500), [])
  assert.deepEqual(look(3000), [])
  assert.deepEqual(look(3600), ["inbox/a.txt"])
  assert.deepEqual(look(9000), [])
  appendFileSync(join(p.root, "inbox/a.txt"), " three")
  look(10_000)
  assert.deepEqual(look(13_000), [], "added: a change starts nothing")
  appendFileSync(join(p.root, "inbox/a.txt"), " four")
  look(14_000, true)
  assert.deepEqual(look(17_000, true), ["inbox/a.txt"])
  rmSync(join(p.root, "inbox/a.txt"))
  look(18_000)
  p.write("inbox/a.txt", "again")
  look(19_000)
  assert.deepEqual(look(22_000), ["inbox/a.txt"])
})

const FILES = `
version: 1
inputs: { path: { type: string, required: true } }
triggers: [ { type: files, paths: [inbox/*], inputs: { path: "{{ file.path }}" } } ]
nodes:
  a: { type: set, values: { got: "{{ inputs.path }}" } }
`

test("the host starts one run per new file, not for what was there", async (t) => {
  const p = project(t, { f: FILES })
  mkdirSync(join(p.root, "inbox"), { recursive: true })
  p.write("inbox/old.txt", "old")
  const first = await p.host()
  await settle()
  await first.close()
  p.write("inbox/new.txt", "new")
  await p.host()
  await until(() => p.runs("f").length === 1)
  await settle()
  await settle()
  assert.deepEqual(p.runs("f").map((r) => [r.trigger, r.inputs.path]), [["files", "inbox/new.txt"]])
})

const HOOK = `
version: 1
inputs: { title: { type: string, required: true }, from: { type: string } }
triggers: [ { type: webhook, secret: hook, inputs: { title: "{{ request.body.title }}", from: "{{ request.query.from }}" } } ]
nodes:
  a: { type: set, values: { title: "{{ inputs.title }}" } }
`
const SECRET = "s3cret-for-the-test"

test("a hook takes a signed or bearer call, once per delivery", async (t) => {
  process.env.OPENFLOW_TEST_HOOK = SECRET
  const p = project(t, { f: HOOK, quiet: "version: 1\nnodes:\n  a: { type: set, values: {} }\n", broken: HOOK.replace("type: set", "type: sett") }, `${CONFIG}secrets: { hook: { env: OPENFLOW_TEST_HOOK } }\n`)
  await p.host()
  const told: string[] = []
  let web = await startFlowWeb({ root: p.root, write: true, log: (line) => told.push(line) })
  t.after(() => web.close())
  const body = JSON.stringify({ title: "Broken printer" })
  const sign = (text: string) => ({ "x-openflow-signature": `sha256=${createHmac("sha256", SECRET).update(text).digest("hex")}` })
  const call = async (flow: string, headers: Record<string, string>, text = body, type = "application/json") => {
    const reply = await fetch(`http://127.0.0.1:${web.port}/hook/${flow}`, { method: "POST", headers: { "content-type": type, ...headers }, body: text })
    return { status: reply.status, body: await reply.json() as Record<string, unknown> }
  }

  const wrong = await call("f", sign(`${body} `))
  const unknown = await call("nothing", sign(body))
  const plain = await call("quiet", sign(body))
  assert.equal(wrong.status, 401)
  assert.deepEqual(unknown, wrong)
  assert.deepEqual(plain, wrong)
  assert.deepEqual(await call("broken", sign(body)), wrong)
  // The log says why, and the caller learns nothing of it.
  assert.deepEqual(told.map((line) => line.split("refused: ")[1]), ["the signature or token does not fit its secret", "no flow has that name", "the flow has no webhook trigger", "the flow has errors: openflow validate broken"])
  assert.equal((await call("f", { authorization: "Bearer nope" })).status, 401)
  assert.equal((await call("f", sign(body), body, "text/plain")).status, 415)
  assert.equal((await call("f", sign("x".repeat(1024 * 1024 + 1)), "x".repeat(1024 * 1024 + 1))).status, 413)
  assert.equal((await call("f", sign("{"), "{")).status, 400)
  assert.equal((await call("f", sign("{}"), "{}")).status, 400, "a required input is missing")

  const first = await call("f?from=desk&token=mine", { ...sign(body), "x-openflow-delivery": "d-1" })
  assert.equal(first.status, 202)
  await web.close()
  web = await startFlowWeb({ root: p.root, write: true })
  const again = await call("f", { ...sign(body), "x-openflow-delivery": "d-1" })
  assert.deepEqual(again.body, { run: first.body.run, repeated: true })
  const bearer = await call("f", { authorization: `Bearer ${SECRET}` })
  await until(() => p.runs("f").filter((r) => r.status === "succeeded").length === 2)
  await settle()
  assert.deepEqual(p.runs("f").map((r) => r.id).sort(), [first.body.run, bearer.body.run].sort())
  assert.equal(p.runs("f").find((r) => r.id === first.body.run)!.inputs.from, "desk")

  await web.close()
  web = await startFlowWeb({ root: p.root, write: false })
  assert.equal((await call("f", { authorization: `Bearer ${SECRET}` })).status, 403)
})
