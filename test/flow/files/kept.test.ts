// A file of the run itself (a saved attachment, an artifact) is read by `file` and sent by `attach:`.
import assert from "node:assert/strict"
import { test } from "node:test"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { finished, project, start } from "../run/helpers.ts"

const noSandbox = sandboxStatus({ network: "deny" }) === "unavailable"
const CONFIG = `version: 1
providers: { fake: { type: mock } }
converters: { pdf: [cat, "{file}"] }
`
const flow = (path: string) => `version: 1
nodes:
  mail: { type: file, action: read, path: inbox/a.eml }
  bill: { type: file, action: read, path: "${path}" }
  save: { type: record, action: create, kind: bill, fields: { title: "{{ nodes.bill.output.text }}" } }
  see: { type: agent, provider: fake, prompt: look, attach: ["{{ nodes.mail.output.attachments }}", "{{ nodes.mail.output.attachments[0].path }}"] }
edges: [mail -> bill, bill -> save, save -> see]
`

async function run(path: string) {
  const p = project({ f: flow(path) })
  p.write(".flows/config.yaml", CONFIG)
  p.write(".flows/kinds/bill.yaml", "version: 1\nprefix: BIL\nstatuses: [ { id: open } ]\nfields: { note: { type: string } }\n")
  p.write(".flows/runs/other/files/mail/1/1-bill.pdf", "not yours")
  p.write("inbox/a.eml", ["Subject: Bill", "Content-Type: multipart/mixed; boundary=b", "", "--b", "", "See attached.", "--b", "Content-Type: application/pdf", 'Content-Disposition: attachment; filename="bill.pdf"', "", "Invoice 7", "--b--"].join("\r\n"))
  const engine = await p.engine()
  return { p, done: await finished(engine, await start(engine, "f")) }
}

test("mail, its PDF, a record: a saved attachment is read and attached", { skip: noSandbox }, async () => {
  const { p, done } = await run("{{ nodes.mail.output.attachments[0].path }}")
  assert.equal(done.status, "succeeded", JSON.stringify(done.error))
  assert.equal((done.nodes.save!.output as { title: string }).title, "Invoice 7")
  assert.deepEqual(p.fake.calls[0]!.files!.map((f) => [f.name, f.type]), [["bill.pdf", "application/pdf"], ["1-bill.pdf", "application/pdf"]])
})

test("nothing else under .flows/runs is opened", { skip: noSandbox }, async () => {
  for (const path of [".flows/runs/other/files/mail/1/1-bill.pdf", "../other/files/mail/1/1-bill.pdf"]) {
    const { done } = await run(`{{ '${path}' }}`)
    assert.equal(done.error!.code, "unsafe_path", path)
  }
})

test("a flow that is called, and one it calls, read and attach what the callers keep", async () => {
  const p = project({
    f: `version: 1
nodes:
  mail: { type: file, action: read, path: inbox/a.eml }
  one: { type: flow, flow: g, inputs: { file: "{{ nodes.mail.output.attachments[0].path }}" } }
edges: [mail -> one]
outputs: { text: nodes.one.output.text }
`,
    g: `version: 1
inputs: { file: { type: string } }
nodes:
  two: { type: flow, flow: h, inputs: { file: "{{ inputs.file }}" } }
outputs: { text: nodes.two.output.text }
`,
    h: `version: 1
inputs: { file: { type: string } }
nodes:
  read: { type: file, action: read, path: "{{ inputs.file }}" }
  see: { type: agent, provider: fake, prompt: look, attach: ["{{ inputs.file }}"] }
edges: [read -> see]
outputs: { text: nodes.read.output }
`,
  })
  p.write("inbox/a.eml", ["Subject: Bill", "Content-Type: multipart/mixed; boundary=b", "", "--b", "", "See attached.", "--b", "Content-Type: text/plain", 'Content-Disposition: attachment; filename="bill.txt"', "", "Invoice 7", "--b--"].join("\r\n"))
  const engine = await p.engine()
  const done = await finished(engine, await start(engine, "f"))
  assert.equal(done.status, "succeeded", JSON.stringify(done.error))
  assert.equal(done.outputs!.text, "Invoice 7")
  assert.deepEqual(p.fake.calls[0]!.files!.map((f) => f.name), ["1-bill.txt"])
})
