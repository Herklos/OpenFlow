import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { crc32, deflateRawSync } from "node:zlib"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { readDocument } from "../../../src/flow/files/convert/document.ts"
import { onPath } from "../../../src/flow/files/convert/programs.ts"
import { inOrder, sheetNames } from "../../../src/flow/files/convert/sheets.ts"
import { xmlProblem } from "../../../src/flow/files/xml.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { finished, project, start } from "../run/helpers.ts"

function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text)
    const shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0)
    shared.writeUInt16LE(8, 4)
    shared.writeUInt32LE(crc32(text), 10)
    shared.writeUInt32LE(data.length, 14)
    shared.writeUInt32LE(Buffer.byteLength(text), 18)
    shared.writeUInt16LE(name.length, 22)
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), shared, Buffer.from(name), data])
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(at, 10)
    list.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), shared, tail, Buffer.from(name)]))
    parts.push(local)
    at += local.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.write("PK\x05\x06", 0, "latin1")
  end.writeUInt16LE(list.length, 8)
  end.writeUInt16LE(list.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, directory, end])
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const NAMES = ["Time", "Rates &amp; fees", "10 é", "2"]
const book = zip({
  "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${NAMES.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
  "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<workbook ${NS}><sheets>${NAMES.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${NAMES.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  ...Object.fromEntries(NAMES.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>col${i}</t></is></c></row></sheetData></worksheet>`])),
})
const WANTED = ["Time", "Rates & fees", "10 é", "2"]

test("a workbook says the order and the full names of its sheets", () => {
  assert.deepEqual(sheetNames(book), WANTED)
  for (const broken of [Buffer.from("x"), Buffer.alloc(0), book.subarray(0, 300), Buffer.concat([book.subarray(-22)])]) assert.deepEqual(sheetNames(broken), [])
})

test("sheets come in that order, and one that is not named is kept at the end", () => {
  const made = ["2", "10 é", "Other", "Rates _ fees", "Time"].map((name) => ({ name }))
  assert.deepEqual(inOrder(made, WANTED).map((one) => one.name), [...WANTED, "Other"])
  assert.deepEqual(inOrder([{ name: "a_b", n: 1 }, { name: "a b", n: 2 }], ["a b", "a_b"]).map((one) => one.n), [2, 1])
  assert.deepEqual(inOrder(made, []), made)
})

test("LibreOffice: sheets are read in the order of the workbook", { skip: !onPath("soffice") || sandboxStatus({ network: "deny" }) === "unavailable", timeout: 120_000 }, async () => {
  const p = project({ work: "version: 1\nnodes:\n  a: { type: human, prompt: x }\n" })
  const path = join(p.root, "b.xlsx")
  writeFileSync(path, book)
  const read = await readDocument({ root: p.root, config: loadConfig(p.root).config, signal: new AbortController().signal, path, name: "b.xlsx" }, "xlsx") as { sheets: { name: string; columns: string[] }[] }
  assert.deepEqual(read.sheets.map((one) => [one.name, one.columns[0]]), WANTED.map((name, i) => [name, `col${i}`]))
})

test("XML that a program would refuse is told, with the line", () => {
  for (const good of ["", "<a/>", '<?xml version="1.0"?>\n<!-- a & b < c -->\n<a:b x="1 &amp; 2" y=\'"\'><c>&#233;&#xe9;</c><d /></a:b >\n', "<a><![CDATA[ & < ]]></a>", "<a>5 > 4</a>", "<é/>"]) assert.equal(xmlProblem(good), undefined, good)
  for (const [bad, said] of [["<a>\nB & S</a>", /^line 2: a bare `&`.*xml\(value\)/], ["<a>B <Ltd></a>", /`<\/a>` where `<\/Ltd>` is due/], ["<a>1 < 2</a>", /begins no tag/], ["<a>", /not closed/], ["</a>", /closes nothing/], ['<a x="B & S"/>', /bare `&`/], ["<a x=1/>", /is not a tag/], ["<!-- x", /has no end/]] as const) assert.match(xmlProblem(bad) ?? "", said, bad)
  const before = performance.now()
  xmlProblem(`<a ${" ".repeat(200_000)}`)
  xmlProblem("<a>".repeat(200_000))
  assert.equal(xmlProblem(`${"<a>x</a>".repeat(300_000)}&amp;`), undefined)
  assert.ok(performance.now() - before < 2000)
})

test("a flow writes a name with & into a payment file, and a broken file is not written", async () => {
  const flow = (how: string) => `version: 1
nodes:
  pay: { type: file, action: write, path: out/pay.xml, content: "<D>{{ lines(parse_json('[{\\"n\\":\\"Brown & Sons <Ltd>\\"}]'), '<Nm>{n${how}}</Nm>') }}</D>" }
  back: { type: file, action: read, path: out/pay.xml }
edges: [pay -> back]
outputs: { text: nodes.back.output }
`
  const run = async (how: string) => { const engine = await project({ flow: flow(how) }).engine(); return finished(engine, await start(engine, "flow")) }
  assert.equal((await run(":xml")).outputs!.text, "<D><Nm>Brown &amp; Sons &lt;Ltd&gt;</Nm></D>")
  const failed = await run("")
  assert.deepEqual([failed.status, failed.error?.code], ["failed", "invalid_file"])
})
