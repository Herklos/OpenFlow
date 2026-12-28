// doc_text(): what a file node read, whatever its format, as text for a prompt.
import assert from "node:assert/strict"
import { test } from "node:test"
import { docText } from "../../../src/flow/def/functions/text.ts"
import { evaluate } from "../../../src/flow/def/index.ts"

test("every format a file node reads comes out as text", () => {
  assert.equal(docText("plain"), "plain")
  assert.equal(docText(null), "")
  assert.equal(docText({ text: "a contract", scanned: false }), "a contract")
  assert.equal(docText({ front: { title: "Rules", tags: [] }, body: "Be kind." }), "title: Rules\ntags: []\n\nBe kind.")
  assert.equal(docText({ front: null, body: "Be kind." }), "Be kind.")
  assert.equal(docText([{ sku: "A", qty: 2 }]), "| sku | qty |\n| --- | --- |\n| A | 2 |")
  assert.equal(docText({ sheets: [{ name: "May", columns: ["a"], rows: [{ a: "1" }] }] }), "## May\n\n| a |\n| --- |\n| 1 |")
  assert.equal(docText([{ path: "in/a.txt", name: "a.txt", content: "one" }, { path: "in/b.pdf", name: "b.pdf", content: { text: "two", scanned: false } }]), "## in/a.txt\n\none\n\n## in/b.pdf\n\ntwo")
  assert.equal(docText({ total: 3 }), '{"total":3}')
})

test("a scan nobody read is said, and one a program read comes with a warning", () => {
  assert.equal(docText({ text: "", scanned: true }), "See the attached file.")
  assert.equal(docText({ text: "", scanned: true }, "Not read."), "Not read.")
  assert.match(docText({ text: "Total 12\n", scanned: true, ocr: true }), /^Total 12\n\n\(A program read this from a scan/)
})

test("a mail comes with who wrote it, when, and what was attached", () => {
  const mail = { from: { name: "Ann", address: "ann@example.com" }, to: [{ name: "", address: "me@example.com" }], cc: [], subject: "Bill", date: "2026-03-01T10:00:00Z", message_id: null, in_reply_to: null, text: "Hello", attachments: [{ name: "bill.pdf" }] }
  assert.equal(evaluate("doc_text(nodes.doc.output)", { nodes: { doc: { output: mail } } } as never), "From: Ann <ann@example.com>\nTo: me@example.com\nDate: 2026-03-01T10:00:00Z\nSubject: Bill\nAttachments: bill.pdf\n\nHello")
})
