import { test } from "node:test"
import assert from "node:assert/strict"
import { clockText, draftOf, quietError, quietTimes, sent, sourceOf, sourceText, urlError } from "../../../../apps/openflow/src/settings/project/config.ts"
import type { KnowledgeSource } from "../../../../src/flow/types.ts"

test("quiet hours fill time fields, also when written short", () => {
  assert.deepEqual(quietTimes("8:00-17:30"), { from: "08:00", to: "17:30" })
  assert.deepEqual(quietTimes(null), { from: "22:00", to: "07:00" })
  assert.equal(clockText("7:05"), "07:05")
  assert.match(quietError("08:00", "08:00"), /differ/)
  assert.match(quietError("", "08:00"), /both/)
  assert.equal(quietError("22:00", "07:00"), "")
})

test("a command is never sent back, and an address is checked", () => {
  assert.deepEqual(sent([{ on: ["digest"], at: "08:00", command: true }, { on: ["digest", "failed"], at: "09:00", url: "https://a.example" }]), [{ on: ["digest", "failed"], at: "09:00", url: "https://a.example" }])
  for (const bad of ["", "a.example", "ftp://a.example", "https://"]) assert.match(urlError(bad, []), /https/)
  assert.match(urlError("https://a.example", ["https://a.example"]), /already/)
  assert.equal(urlError(" https://a.example/x ", []), "")
})

test("a source goes through its form unchanged", () => {
  const sources: KnowledgeSource[] = [{ paths: ["docs/**/*.md", "a.md"] }, { kind: "ticket", where: "record.status == 'solved'", fields: ["reply", "body"] }, { kind: "ticket" }, { runs: "triage" }]
  for (const source of sources) assert.deepEqual(sourceOf(draftOf("x", source), []), { source, errors: {} })
  assert.deepEqual(Object.keys(sourceOf(draftOf("no spaces"), []).errors), ["name", "paths"])
  assert.match(sourceOf({ ...draftOf("a"), paths: "x" }, ["a"]).errors.name!, /taken/)
  const titles = { kinds: { ticket: "Tickets" }, flows: {} }
  assert.equal(sourceText(sources[1]!, titles), "Records: Tickets where record.status == 'solved', reading only reply, the text")
  assert.equal(sourceText(sources[3]!, titles), "What finished runs of triage gave")
})
