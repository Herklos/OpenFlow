import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { runDir } from "../../../src/flow/run/journal.ts"
import { project, run } from "../host/helpers.ts"

const FLOW = `version: 1
nodes:
  read: { type: file, action: read, path: inbox/a.eml }
  events: { type: file, action: read, path: inbox/a.ics }
  draft: { type: file, action: write, path: out/reply.eml, content: { to: "{{ nodes.read.output.from.address }}", subject: "Re: {{ nodes.read.output.subject }}", text: "Thank you." } }
  plan: { type: file, action: write, path: out/plan.ics, content: "{{ nodes.events.output }}" }
edges: [ { from: read, to: events }, { from: events, to: draft }, { from: draft, to: plan } ]
`

test("a file node reads a mail with its attachments, and writes a mail and a calendar", async (t) => {
  const p = project(t, { mail: FLOW })
  p.write("inbox/a.eml", ["From: Ann <ann@example.test>", "Subject: Invoice", "Content-Type: multipart/mixed; boundary=b", "", "--b", "", "See attached.", "--b", "Content-Type: text/csv", 'Content-Disposition: attachment; filename="../x.csv"', "", "a,b", "--b--"].join("\r\n"))
  p.write("inbox/a.ics", "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Visit\r\nDTSTART:20260305T120000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n")
  const done = await run(await p.host(), "mail")
  assert.equal(done.status, "succeeded", JSON.stringify(done.error))
  const read = done.nodes.read!.output as { text: string; attachments: { name: string; path: string; size: number }[] }
  assert.equal(read.text, "See attached.")
  assert.deepEqual(read.attachments, [{ name: "x.csv", type: "text/csv", size: 3, path: "files/read/1/1-x.csv" }])
  assert.equal(readFileSync(join(runDir(p.root, done.id), read.attachments[0]!.path), "utf8"), "a,b")
  assert.equal(done.nodes.read!.artifacts?.[0]?.path, "files/read/1/1-x.csv")
  assert.match(readFileSync(join(p.root, "out/reply.eml"), "utf8"), /To: ann@example\.test\r\nSubject: Re: Invoice/)
  assert.match(readFileSync(join(p.root, "out/plan.ics"), "utf8"), /DTSTART:20260305T120000Z/)
})
