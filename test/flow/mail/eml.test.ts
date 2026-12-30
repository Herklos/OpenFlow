import assert from "node:assert/strict"
import { test } from "node:test"
import { htmlText, readEml } from "../../../src/flow/files/mail/eml.ts"
import { writeEml } from "../../../src/flow/files/mail/write.ts"

const mail = (...lines: string[]) => Buffer.from(lines.join("\r\n"), "latin1")

test("folded headers, encoded words, addresses and dates", () => {
  const read = readEml(mail(
    'From: =?iso-8859-1?Q?Ren=E9e_D?= =?iso-8859-1?Q?upont?= <renee@example.test>',
    'To: "Desk, front" <desk@example.test>, team: a@example.test, b@example.test;',
    "Cc: c@example.test (the (nested) boss)",
    "Subject: =?utf-8?B?4oI=?=",
    " =?utf-8?B?rCBkdWU=?=",
    "\tand more",
    "Date: Thu, 5 Mar 2026 09:30:00 +0100 (CET)",
    "Message-ID: <m-1@example.test>",
    "In-Reply-To: <m-0@example.test>",
    "", "hello",
  ))
  assert.deepEqual(read.from, { name: "Renée Dupont", address: "renee@example.test" })
  assert.deepEqual(read.to.map((one) => one.address), ["desk@example.test", "a@example.test", "b@example.test"])
  assert.equal(read.to[0]!.name, "Desk, front")
  assert.deepEqual(read.cc, [{ name: "", address: "c@example.test" }])
  assert.equal(read.subject, "€ due and more")
  assert.equal(read.date, "2026-03-05T08:30:00Z")
  assert.equal(read.message_id, "m-1@example.test")
  assert.equal(read.in_reply_to, "m-0@example.test")
  assert.equal(read.text, "hello")
  assert.deepEqual(read.attachments, [])
})

test("nested multipart with quoted-printable, base64, charsets and attachments", () => {
  const read = readEml(mail(
    "From: a@example.test", 'Content-Type: multipart/mixed; boundary="o"', "",
    "preamble", "--o", "Content-Type: multipart/alternative; boundary=i", "",
    "--i", "Content-Type: text/plain; charset=windows-1252", "Content-Transfer-Encoding: quoted-printable", "",
    "Price: 5 =80, a long =", "line  ", "--i", "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "",
    Buffer.from("<p>hi</p>").toString("base64"), "--i--", "epilogue",
    "--o", "Content-Type: application/pdf", "Content-Transfer-Encoding: base64",
    "Content-Disposition: attachment; filename*0*=utf-8''r%C3%A9; filename*1=sum.pdf", "",
    Buffer.from("%PDF").toString("base64"),
    "--o", "Content-Type: message/rfc822", "", "Subject: inner", "", "x",
  ))
  assert.equal(read.text, "Price: 5 €, a long line")
  assert.equal(read.html, "<p>hi</p>")
  assert.deepEqual(read.attachments.map((a) => [a.name, a.type, a.data.toString()]), [
    ["résum.pdf", "application/pdf", "%PDF"],
    ["attachment-2.eml", "message/rfc822", "Subject: inner\r\n\r\nx"],
  ])
})

test("missing parts: no body, no headers, a boundary that never comes, an unknown charset", () => {
  assert.equal(readEml(mail("Subject: only")).text, "")
  assert.equal(readEml(mail("Subject: s", "Content-Type: multipart/mixed; boundary=zz", "", "bare")).text, "bare")
  assert.equal(readEml(mail("Subject: s", "Content-Type: multipart/mixed", "", "bare")).text, "bare")
  assert.equal(readEml(mail("Subject: s", "Content-Type: text/plain; charset=klingon", "", "ok")).text, "ok")
  const read = readEml(mail("Subject: s", "Content-Type: text/html", "", "<style>a{}</style><p>One &amp; two</p><script>x()"))
  assert.equal(read.text, "One & two")
  assert.equal(read.from, null)
  assert.equal(read.date, null)
  assert.throws(() => readEml(mail("just some words", "")), /not a mail message/)
})

test("a hostile message is bounded", () => {
  const deep = ["Subject: s"]
  for (let i = 0; i < 40; i++) deep.push(`Content-Type: multipart/mixed; boundary=b${i}`, "", `--b${i}`)
  assert.throws(() => readEml(mail(...deep, "", "x")), /more than 20 deep/)
  const many = ["Subject: s", "Content-Type: multipart/mixed; boundary=b", ""]
  for (let i = 0; i < 600; i++) many.push("--b", "", "x")
  assert.throws(() => readEml(mail(...many)), /more than 500 parts/)
  const names = ["../../etc/passwd", "..\\..\\boot.ini", "/abs/.hidden", "..", `${"n".repeat(300)}.pdf`, "a\u0007b.txt"]
  const parts = names.flatMap((name) => ["--b", `Content-Disposition: attachment; filename="${name.replace(/\\/g, "\\\\")}"`, "", "x"])
  const read = readEml(mail("Subject: s", "Content-Type: multipart/mixed; boundary=b", "", ...parts, "--b--"))
  assert.deepEqual(read.attachments.map((a) => a.name), ["passwd", "boot.ini", "hidden", "attachment-4.plain", `${"n".repeat(116)}.pdf`, "ab.txt"])
  const started = Date.now()
  htmlText("<script".repeat(100_000))
  htmlText("<".repeat(500_000))
  readEml(mail(`Subject: ${"=?".repeat(200_000)}`, `To: ${"<".repeat(100_000)}`, "", "x"))
  assert.ok(Date.now() - started < 5000)
})

test("a written mail reads back, and a value cannot add a header", () => {
  const text = writeEml({ from: "Desk <desk@example.test>", to: [{ name: "Zoë", address: "z@example.test" }], subject: "Your order n°7 is ready and this subject is long enough to fold", text: "Hello\nZoë", html: "<p>Hello</p>", in_reply_to: "m-1@example.test" }, new Date("2026-03-05T08:00:00Z"))
  const read = readEml(Buffer.from(text, "latin1"))
  assert.deepEqual(read.from, { name: "Desk", address: "desk@example.test" })
  assert.deepEqual(read.to, [{ name: "Zoë", address: "z@example.test" }])
  assert.equal(read.subject, "Your order n°7 is ready and this subject is long enough to fold")
  assert.equal(read.text, "Hello\nZoë")
  assert.equal(read.html, "<p>Hello</p>")
  assert.equal(read.in_reply_to, "m-1@example.test")
  assert.deepEqual(read.references, ["m-1@example.test"])
  assert.equal(read.date, "2026-03-05T08:00:00Z")
  assert.throws(() => writeEml({ to: "a@example.test", subject: "x\r\nBcc: other@example.test" }), /line break/)
  assert.throws(() => writeEml({ to: "a@example.test", bcc: "x" }), /no "bcc"/)
  assert.throws(() => writeEml({ subject: "x" }), /needs `to`/)
})
