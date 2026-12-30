// Files that leave: a web request with files, a mail draft with attachments, and copies.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { after, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { readEml } from "../../../src/flow/files/mail/eml.ts"
import { runDir } from "../../../src/flow/run/journal.ts"
import { finished, project, start } from "../run/helpers.ts"

/** Not UTF-8, with a line break and what looks like a part separator. */
const BYTES = Buffer.concat([Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 0xff, 0xfe, 13, 10, 0x2d, 0x2d]), Buffer.alloc(5000, 0xa7)])

/** A service that takes a form or a file, and says what it got. */
async function service() {
  const got: { url: string; type: string; body: Buffer }[] = []
  const made = createServer(async (req, res) => {
    const parts: Buffer[] = []
    for await (const part of req) parts.push(part as Buffer)
    got.push({ url: req.url!, type: req.headers["content-type"] ?? "", body: Buffer.concat(parts) })
    res.writeHead(200, { "content-type": "application/json" }).end('{"id":"up-1"}')
  })
  await new Promise<void>((done) => made.listen(0, "127.0.0.1", done))
  after(() => { made.closeAllConnections(); made.close() })
  const form = async (at: number) => new Response(new Uint8Array(got[at]!.body), { headers: { "content-type": got[at]!.type } }).formData()
  return { url: `http://127.0.0.1:${(made.address() as AddressInfo).port}`, got, form }
}

const put = (root: string, path: string, data: Buffer | string) => {
  mkdirSync(join(root, path, ".."), { recursive: true })
  writeFileSync(join(root, path), data)
}

test("a request sends files as a form, or one file as its body", async () => {
  const s = await service()
  const p = project({
    f: `version: 1
nodes:
  make: { type: script, sandbox: false, run: "mkdir -p out; printf 'a,b' > out/rows.csv", artifacts: ["out/*.csv"] }
  form: { type: http, connection: api, method: POST, url: /form, body: { title: "Scan é", tags: [x, y], n: 3 }, files: { file: docs/é scan.pdf, more: ["{{ nodes.make.artifacts }}", ""] }, output: { type: object, required: [id] } }
  whole: { type: http, connection: api, method: PUT, url: /whole, body_file: "docs/é scan.pdf" }
edges: [ make -> form -> whole ]
`,
    gone: `version: 1\nnodes:\n  up: { type: http, connection: api, method: POST, url: /gone, files: { file: docs/none.pdf } }\n`,
    secret: `version: 1\nnodes:\n  up: { type: http, connection: api, method: POST, url: /secret, body_file: .flows/secrets.env, retry: 2 }\n`,
  }, `connections: { api: { type: http, base_url: "${s.url}", headers: { content-type: application/json, x-a: b } } }\n`)
  put(p.root, "docs/é scan.pdf", BYTES)
  p.write(".flows/secrets.env", "A=long-secret\n")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(Object.values(run.nodes).map((n) => n.error)))
  const form = await s.form(0)
  assert.deepEqual([form.get("title"), form.getAll("tags"), form.get("n")], ["Scan é", ["x", "y"], "3"])
  const file = form.get("file") as File
  assert.deepEqual([file.name, file.type], ["é scan.pdf", "application/pdf"])
  assert.ok(Buffer.from(await file.arrayBuffer()).equals(BYTES))
  assert.deepEqual([(form.get("more") as File).name, await (form.get("more") as File).text()], ["rows.csv", "a,b"])
  // The type a connection sets for its other requests stays with them.
  assert.equal(s.got[1]!.type, "application/json")
  assert.ok(s.got[1]!.body.equals(BYTES))
  assert.match(readFileSync(join(runDir(p.root, run.id), "nodes/form/1/log.txt"), "utf8"), /POST .*\/form, é scan\.pdf \(5011 bytes\), rows\.csv \(3 bytes\)/)
  for (const [flow, code] of [["gone", "not_found"], ["secret", "unsafe_path"]] as const) {
    const failed = await finished(e, await start(e, flow))
    assert.equal(failed.nodes.up!.error!.code, code)
    assert.equal(failed.nodes.up!.attempts.length, 1)
  }
  assert.equal(s.got.length, 2)
})

test("a mail draft carries files, which come out as they went in", async () => {
  const p = project({
    f: `version: 1
nodes:
  first: { type: file, action: write, path: out/first.eml, content: { to: ann@example.test, subject: Offer, text: "Voilà.", html: "<p>Voilà.</p>", attachments: ["docs/plan.pdf", { path: docs/plan.pdf, name: other.pdf }] } }
  back: { type: file, action: read, path: out/first.eml }
  again: { type: file, action: write, path: out/again.eml, content: { to: bob@example.test, subject: Fwd, text: See this., attachments: "{{ nodes.back.output.attachments }}" } }
  none: { type: file, action: write, path: out/none.eml, content: { to: bob@example.test, subject: Plain, text: Nothing., attachments: [] } }
edges: [ first -> back -> again -> none ]
`,
    gone: `version: 1\nnodes:\n  w: { type: file, action: write, path: out/gone.eml, content: { to: a@example.test, attachments: docs/none.pdf } }\n`,
  })
  put(p.root, "docs/plan.pdf", BYTES)
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(Object.values(run.nodes).map((n) => n.error)))
  const first = readEml(readFileSync(join(p.root, "out/first.eml")))
  assert.deepEqual([first.text, first.html, first.attachments.map((a) => [a.name, a.type, a.data.equals(BYTES)])], ["Voilà.", "<p>Voilà.</p>", [["plan.pdf", "application/pdf", true], ["other.pdf", "application/pdf", true]]])
  const again = readEml(readFileSync(join(p.root, "out/again.eml")))
  assert.deepEqual([again.text, again.attachments.map((a) => [a.name, a.data.equals(BYTES)])], ["See this.", [["plan.pdf", true], ["other.pdf", true]]])
  assert.doesNotMatch(readFileSync(join(p.root, "out/none.eml"), "utf8"), /multipart/)
  assert.equal((await finished(e, await start(e, "gone"))).nodes.w!.error!.code, "not_found")
  assert.ok(!existsSync(join(p.root, "out/gone.eml")))

  // Another program reads it the same way.
  const python = spawnSync("python3", ["-c", "import sys,email,email.policy\nm=email.message_from_binary_file(open(sys.argv[1],'rb'),policy=email.policy.default)\nprint(m.get_body(('plain',)).get_content().strip())\nprint([(a.get_filename(),len(a.get_payload(decode=True))) for a in m.iter_attachments()])", join(p.root, "out/first.eml")], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf8" } })
  if (!python.error && python.status === 0) assert.equal(python.stdout, "Voilà.\n[('plan.pdf', 5011), ('other.pdf', 5011)]\n")
})

test("a name that is not ASCII keeps its letters in a draft", async () => {
  const p = project({ f: `version: 1\nnodes:\n  w: { type: file, action: write, path: a.eml, content: { to: a@example.test, attachments: 'docs/reçu "1".txt' } }\n` })
  put(p.root, 'docs/reçu "1".txt', "x")
  const e = await p.engine()
  await finished(e, await start(e, "f"))
  assert.match(readFileSync(join(p.root, "a.eml"), "utf8"), /filename="recu _1_\.txt"; filename\*=utf-8''re%C3%A7u%20%221%22\.txt/)
  assert.equal(readEml(readFileSync(join(p.root, "a.eml"))).attachments[0]!.name, 'reçu 1.txt')
})

test("copy puts files where they are kept, once, and never over another", async () => {
  const p = project({
    f: `version: 1
nodes:
  mail: { type: file, action: read, path: in/a.eml }
  keep: { type: file, action: copy, path: "{{ nodes.mail.output.attachments }}", to: "bills/2026/" }
  one: { type: file, action: copy, path: "{{ nodes.keep.output[0].path }}", to: bills/latest.pdf }
  all: { type: file, action: copy, glob: "bills/2026/*", to: archive/ }
edges: [ mail -> keep -> one -> all ]
`,
    own: `version: 1\nnodes:\n  w: { type: file, action: copy, path: in/a.eml, to: .flows/flows/x.yaml }\n  r: { type: file, action: copy, path: in/a.eml }\n`,
    out: `version: 1\ninputs: { to: string }\nnodes:\n  w: { type: file, action: copy, path: in/a.eml, to: "{{ inputs.to }}" }\n`,
  })
  put(p.root, "in/a.eml", ["Subject: Bill", "Content-Type: multipart/mixed; boundary=b", "", "--b", "", "Hi", "--b", "Content-Type: application/pdf", "Content-Transfer-Encoding: base64", 'Content-Disposition: attachment; filename="bill.pdf"', "", BYTES.toString("base64"), "--b--"].join("\r\n"))
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(Object.values(run.nodes).map((n) => n.error)))
  assert.deepEqual(run.nodes.keep!.output, [{ from: "files/mail/1/1-bill.pdf", path: "bills/2026/bill.pdf" }])
  assert.deepEqual(run.nodes.one!.output, { from: "bills/2026/bill.pdf", path: "bills/latest.pdf" })
  for (const path of ["bills/2026/bill.pdf", "bills/latest.pdf", "archive/bill.pdf", "bills/2026/bill.pdf"]) assert.ok(readFileSync(join(p.root, path)).equals(BYTES), path)
  // The same files again are no trouble; another file of that name is not replaced.
  assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")
  writeFileSync(join(p.root, "bills/2026/bill.pdf"), "changed")
  const third = await finished(e, await start(e, "f"))
  assert.equal(third.nodes.keep!.error!.code, "exists")
  assert.equal(readFileSync(join(p.root, "bills/2026/bill.pdf"), "utf8"), "changed")
  for (const to of ["../a", ".flows/config.yaml", ".git/hooks/x", ".opencode/a"]) {
    assert.equal((await finished(e, await start(e, "out", { to }))).nodes.w!.error!.code, "unsafe_path", to)
  }
  const found = loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "own")!.problems.map((x) => x.path)
  assert.deepEqual(found.filter((x) => x.startsWith("nodes.")).sort(), ["nodes.r.to", "nodes.w.to"])
})

test("what cannot be sent is said when the flow is read", () => {
  const p = project({
    f: `version: 1
nodes:
  get: { type: http, url: "https://example.test/a", files: { file: a.pdf } }
  both: { type: http, method: POST, url: "https://example.test/a", body: { a: 1 }, body_file: a.pdf }
  text: { type: http, method: POST, url: "https://example.test/a", body: hello, files: { file: a.pdf } }
  none: { type: http, method: POST, url: "https://example.test/a", files: {} }
  good: { type: http, method: POST, url: "https://example.test/a", body: { a: 1 }, files: { file: "{{ nodes.get.artifacts }}" } }
`,
  })
  const found = loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.filter((x) => x.severity === "error").map((x) => x.path)
  assert.deepEqual(found.sort(), ["nodes.both.body_file", "nodes.get.files", "nodes.none.files", "nodes.text.body"])
})
