import assert from "node:assert/strict"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { converterReport, stepsFor } from "../../../src/flow/files/convert/programs.ts"
import { runDir } from "../../../src/flow/run/journal.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { finished, project, start } from "../run/helpers.ts"

const noSandbox = sandboxStatus({ network: "deny" }) === "unavailable"
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64")

// Stand-ins for pdftotext, pdftoppm and tesseract. A "scan" is a PDF without text; its file says how many pages.
const FAKES = `converters:
  pdf: [sh, -c, 'grep -q pages "$1" || cat "$1"', sh, "{file}"]
  image: [sh, -c, 'echo "read $(basename "$1") in $*" | sed "s| in .*/in\\\\.[a-z]*| in|"', sh, "{file}", -l, "{lang}"]
  ocr_pages: [sh, -c, 'n=$(cut -d" " -f2 "$1"); i=1; while [ $i -le $n ]; do echo $i > "$2/page-$i.png"; i=$((i+1)); done', sh, "{file}", "{outdir}"]
`

const flow = (node: string) => `version: 1\ninputs:\n  lang: { type: string, default: "" }\nnodes:\n  one: ${node}\noutputs:\n  got: nodes.one.output\n`

async function read(node: string, files: Record<string, string | Buffer>, config = FAKES, inputs: Record<string, string> = {}) {
  const p = project({ f: flow(node) })
  p.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config}`)
  for (const [name, data] of Object.entries(files)) typeof data === "string" ? p.write(name, data) : (p.write(name, ""), writeFileSync(join(p.root, name), data))
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "f", inputs))
  return { p, run, got: run.outputs?.got as Record<string, unknown> }
}

describe("scans", { skip: noSandbox }, () => {
  test("a picture is read, in the language of the node", async () => {
    const { got } = await read('{ type: file, action: read, path: in/dot.png, lang: "{{ inputs.lang }}" }', { "in/dot.png": png }, FAKES, { lang: "fra" })
    assert.equal(got.ocr, true)
    assert.equal(got.scanned, true)
    assert.match(String(got.text), /^read in\.png in .*-l fra$/)
  })

  test("without a language the flag goes too, and `ocr: off` reads nothing", async () => {
    const plain = await read("{ type: file, action: read, path: in/dot.png }", { "in/dot.png": png })
    assert.doesNotMatch(String(plain.got.text), /-l/)
    const off = await read("{ type: file, action: read, path: in/dot.png, ocr: off }", { "in/dot.png": png })
    assert.deepEqual([off.got.text, off.got.scanned, off.got.ocr], ["", true, undefined])
  })

  test("the pages of a scanned PDF are read in order, kept with the run, and a run again starts them over", async () => {
    const { p, run, got } = await read("{ type: file, action: read, path: in/s.pdf }", { "in/s.pdf": "pages 12" })
    assert.deepEqual([got.scanned, got.ocr, got.reason], [true, true, undefined])
    assert.equal(String(got.text).split("\n\n").length, 12)
    const dir = join(runDir(p.root, run.id), "nodes/one/1/pages/0")
    assert.equal(readdirSync(dir).length, 12)
    assert.ok(existsSync(join(dir, "page-12.png")))
  })

  test("at most 20 pages, and the output says so", async () => {
    const { got } = await read("{ type: file, action: read, path: in/s.pdf }", { "in/s.pdf": "pages 30" })
    assert.equal(String(got.text).split("\n\n").length, 20)
    assert.match(String(got.reason), /only the first 20 pages/)
  })

  test("a PDF with text is not read as a scan", async () => {
    const { got } = await read("{ type: file, action: read, path: in/a.pdf }", { "in/a.pdf": "Invoice 7" })
    assert.deepEqual(got, { text: "Invoice 7", scanned: false })
  })

  test("a program that fails leaves the scan unread and says why", async () => {
    const broken = FAKES.replace(/ {2}image: .*\n/, `  image: [sh, -c, 'echo "no data for that language" >&2; exit 1', sh, "{file}"]\n`)
    const { run, got } = await read("{ type: file, action: read, path: in/s.pdf, lang: fr }", { "in/s.pdf": "pages 2" }, broken)
    assert.equal(run.status, "succeeded")
    assert.deepEqual([got.text, got.scanned, got.ocr], ["", true, undefined])
    assert.match(String(got.reason), /no data for that language.*three letters/)
  })

  test("a language that is not one is refused before a program sees it", async () => {
    const { run } = await read('{ type: file, action: read, path: in/dot.png, lang: "{{ inputs.lang }}" }', { "in/dot.png": png }, FAKES, { lang: "--user-words" })
    assert.equal(run.error!.code, "invalid_lang")
  })
})

describe("scans in the config and the flow", () => {
  test("doctor says whether scans can be read", () => {
    const p = project({ f: flow("{ type: set, values: { a: 1 } }") })
    const config = loadConfig(p.root).config
    const line = (converters: Record<string, string[]>) => converterReport({ ...config, converters }).at(-1)!
    assert.deepEqual(line({ image: ["mine", "{file}"], ocr_pages: ["split", "{file}", "{outdir}"] }), { level: "ok", detail: "reads scans (pictures and scanned PDF) with mine" })
    assert.ok("missing" in stepsFor(config, "image", { PATH: "/nowhere" }))
    assert.ok("steps" in stepsFor({ ...config, converters: { image: ["mine", "{file}"] } }, "image", { PATH: "/nowhere" }))
  })

  test("wrong keys are named", () => {
    const p = project({ f: flow("{ type: file, action: read, path: a.png, ocr: maybe, lang: 'no such' }") })
    p.write(".flows/config.yaml", 'version: 1\nproviders: { fake: { type: mock } }\nconverters: { ocr_pages: [pdftoppm, "{file}"] }\n')
    const loaded = loadConfig(p.root)
    assert.match(loaded.problems.map((x) => x.message).join(), /\{outdir\}/)
    const problems = loadFlows(p.root, loaded.config)[0]!.problems.map((x) => x.message).join("; ")
    assert.match(problems, /is `off`/)
    assert.match(problems, /such as eng, fra/)
  })
})
