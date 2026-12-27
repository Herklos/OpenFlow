import assert from "node:assert/strict"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { converterWarnings } from "../../../src/flow/files/convert/node.ts"
import { converterReport, onPath } from "../../../src/flow/files/convert/programs.ts"
import { artifactsOf } from "../../../src/flow/run/artifacts/read.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { finished, project, start } from "../run/helpers.ts"

const noSandbox = sandboxStatus({ network: "deny" }) === "unavailable"
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64")

// Stand-ins for pdftotext and pandoc, so that these tests say the same on a machine without them.
const FAKES = `converters:
  pdf: [sh, -c, 'cat "$1"', sh, "{file}"]
  docx: [sh, -c, 'echo "boom: $1 is broken" >&2; echo more >&2; exit 3', sh, "{file}"]
  write_pdf: [sh, -c, '{ echo PDF; cat "$1"; } > "$2"', sh, "{file}", "{out}"]
  write_docx: [sh, -c, 'echo x > "$PWD/../escape"; echo nope > "$1/stolen" 2>/dev/null; cp "$2" "$3"', sh, "ROOT", "{file}", "{out}"]
`

const FLOW = `version: 1
nodes:
  scan: { type: file, action: read, path: in/empty.pdf }
  text: { type: file, action: read, path: in/a.pdf }
  photo: { type: file, action: read, path: in/dot.png, ocr: off }
  all: { type: file, action: read, glob: "in/*.pdf" }
  out: { type: file, action: write, path: out/r.pdf, content: "# {{ nodes.text.output.text }}\\n\\n{{ md_table(parse_json('[{\\"a\\":\\"x|y\\"}]')) }}" }
edges: [scan -> text, text -> photo, photo -> all, all -> out]
outputs: { scan: nodes.scan.output, text: nodes.text.output, photo: nodes.photo.output, all: "len(nodes.all.output)", out: nodes.out.output }
`

function setup(flow: string, config = FAKES) {
  const p = project({ f: flow })
  p.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config.replaceAll("ROOT", p.root)}`)
  p.write("in/a.pdf", "Invoice 7\f")
  p.write("in/empty.pdf", "\f\f")
  writeFileSync(join(p.root, "in/dot.png"), png)
  return p
}

const run = async (p: ReturnType<typeof setup>) => {
  const engine = await p.engine()
  const id = await start(engine, "f")
  return finished(engine, id)
}

const one = (node: string) => `version: 1\nnodes:\n  one: ${node}\n`
const loadProblems = (node: string) => {
  const p = project({ f: one(node) })
  return loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.map((x) => x.message).join("; ")
}

describe("documents", () => {
  test("read and write through converters", { skip: noSandbox }, async () => {
    const p = setup(FLOW)
    const done = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.deepEqual(done.outputs!.scan, { text: "", scanned: true })
    assert.deepEqual(done.outputs!.text, { text: "Invoice 7", scanned: false })
    assert.deepEqual(done.outputs!.photo, { path: "in/dot.png", name: "dot.png", size: png.length, type: "image/png", width: 4, height: 4, text: "", scanned: true })
    assert.equal(done.outputs!.all, 2)
    assert.equal(readFileSync(join(p.root, "out/r.pdf"), "utf8"), "PDF\n# Invoice 7\n\n| a |\n| --- |\n| x\\|y |")
    assert.deepEqual(artifactsOf(done).map((a) => [a.node, a.name]), [["out", "out/r.pdf"]])
  })

  test("a converter writes nothing into the project", { skip: noSandbox || sandboxStatus() !== "on" }, async () => {
    const p = setup(one('{ type: file, action: write, path: out/a.docx, content: hi }'))
    const done = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.ok(!existsSync(join(p.root, "stolen")))
  })

  test("a failing converter names the program and its first error line", { skip: noSandbox }, async () => {
    const p = setup(one("{ type: file, action: read, path: in/a.docx }"))
    p.write("in/a.docx", "x")
    const done = await run(p)
    assert.equal(done.error!.code, "converter_failed")
    assert.match(done.error!.message, /sh failed: boom: .*in\.docx is broken$/)
  })

  test("paths follow the file node's rules", { skip: noSandbox }, async () => {
    const p = setup(one("{ type: file, action: read, path: .flows/runs/x.pdf }"))
    assert.match(loadFlows(p.root, loadConfig(p.root).config)[0]!.problems[0]!.message, /belongs to the engine/)
  })

  test("bytes read as text say what to do", async () => {
    const p = setup(one("{ type: file, action: read, path: in/dot.txt }"), "")
    writeFileSync(join(p.root, "in/dot.txt"), png)
    const done = await run(p)
    assert.equal(done.error!.code, "not_text")
    assert.match(done.error!.message, /format:.*attach/)
  })

  test("what a format can not do is said when the flow is loaded", () => {
    assert.match(loadProblems("{ type: file, action: write, path: a.xlsx, content: x }"), /can not be written/)
    assert.match(loadProblems("{ type: file, action: append, path: a.pdf, content: x }"), /cannot be appended/)
    assert.match(loadProblems("{ type: file, action: read, path: a.txt, format: html }"), /written, not read/)
    assert.match(loadProblems("{ type: file, action: write, path: a.md, content: x, template: t.css }"), /is for docx, pdf, html/)
    assert.equal(loadProblems("{ type: file, action: write, path: a.html, content: x }"), "")
  })

  test("a converter that is not named is reported", () => {
    const p = setup(one("{ type: file, action: read, path: x.md }"), "converters: { pdf: [cat], doc: [x] }\n")
    assert.match(loadConfig(p.root).problems.map((x) => x.message).join("; "), /\{file\}.*unknown converter/)
    assert.match(converterReport(loadConfig(p.root).config)[0]!.detail, /^reads text/)
  })

  // A program that is not there, so that the test does not depend on what this machine has.
  const NONE = "PATH_HAS_NO_SUCH_PROGRAM"

  test("no converter: a read gives an empty scan that says what to install", async () => {
    const flow = `version: 1
nodes:
  doc: { type: file, action: read, path: in/a.pdf }
  book: { type: file, action: read, path: in/a.xlsx }
edges: [doc -> book]
outputs: { doc: nodes.doc.output, book: nodes.book.output }
`
    const p = setup(flow, "")
    p.write("in/a.xlsx", "x")
    const path = process.env.PATH
    process.env.PATH = NONE
    try {
      const done = await run(p)
      assert.equal(done.status, "succeeded", JSON.stringify(done.error))
      const doc = done.outputs!.doc as { text: string; scanned: boolean; reason: string }
      assert.deepEqual([doc.text, doc.scanned], ["", true])
      assert.match(doc.reason, /cannot read "in\/a\.pdf": install pdftotext/)
      assert.deepEqual((done.outputs!.book as { sheets: unknown[] }).sheets, [])
      const [warning] = converterWarnings(loadConfig(p.root).config, loadFlows(p.root, loadConfig(p.root).config)[0]!.def!)
      assert.equal(warning!.severity, "warning")
      assert.match(warning!.message, /reading pdf gives no text on this machine: install pdftotext/)
    } finally { process.env.PATH = path }
  })

  test("required: false gives null for what is not there, and still fails for a real error", async () => {
    const flow = `version: 1
inputs: { path: { type: string, default: "" } }
nodes:
  none: { type: file, action: read, path: "{{ inputs.path }}", required: false }
  gone: { type: file, action: read, path: in/missing.md, required: false }
  moved: { type: file, action: move, path: in/missing.md, to: out/, required: false }
  unmade: { type: file, action: write, path: out/r.docx, content: hi, required: false }
  after: { type: set, values: { text: "{{ nodes.gone.output.body }}" } }
edges: [none -> gone, gone -> moved, moved -> unmade, unmade -> after]
outputs: { none: nodes.none.output, gone: nodes.gone.output, moved: nodes.moved.output, unmade: nodes.unmade.output, text: nodes.after.output.text }
`
    const p = setup(flow, "")
    const path = process.env.PATH
    process.env.PATH = NONE
    try {
      const done = await run(p)
      assert.equal(done.status, "succeeded", JSON.stringify(done.error))
      assert.deepEqual(done.outputs, { none: null, gone: null, moved: null, unmade: null, text: null })
      assert.match(readFileSync(join(p.root, ".flows/runs", done.id, "nodes/unmade/1/log.txt"), "utf8"), /gives null: cannot write .*install/)
    } finally { process.env.PATH = path }
    for (const [node, code] of [["{ type: file, action: read, path: ../out.md, required: false }", "unsafe_path"], ["{ type: file, action: read, path: in/bad.json, required: false }", "invalid_file"]]) {
      const q = setup(one(node!.replace(/path: ([^,]+),/, `path: "{{ '$1' }}",`)), "")
      q.write("in/bad.json", "{")
      assert.equal((await run(q)).error?.code, code)
    }
  })

  const real = ["pandoc", "soffice", "pdftotext"].every((name) => onPath(name))
  test("real converters: Markdown to docx and pdf, and back; no picture from a path", { skip: noSandbox || !real, timeout: 120_000 }, async () => {
    const flow = `version: 1
nodes:
  docx: { type: file, action: write, path: out/a.docx, content: "# Quote\\n\\npaint ![no](/etc/passwd) <script>x</script>" }
  pdf: { type: file, action: write, path: out/a.pdf, content: "# Quote\\n\\npaint" }
  html: { type: file, action: write, path: out/a.html, format: html, content: "<script>x</script> ![no](/etc/passwd)", template: in/s.css }
  back: { type: file, action: read, path: out/a.docx }
  also: { type: file, action: read, path: out/a.pdf }
edges: [docx -> pdf, pdf -> html, html -> back, back -> also]
outputs: { docx: nodes.back.output.text, pdf: nodes.also.output.text }
`
    const p = setup(flow, "")
    p.write("in/s.css", "body { color: red }")
    const done = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.match(done.outputs!.docx as string, /Quote[\s\S]*paint/)
    assert.match(done.outputs!.pdf as string, /Quote[\s\S]*paint/)
    const html = readFileSync(join(p.root, "out/a.html"), "utf8")
    assert.match(html, /color: red/)
    assert.ok(!html.includes("<script>x") && !html.includes("/etc/passwd"), html)
  })
})
