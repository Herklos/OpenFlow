import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { stubRun } from "../../../src/flow/privacy/stub.ts"
import { needle } from "../../../src/flow/privacy/match.ts"
import { EMAIL, hiring, holding, NAME } from "./fixture.ts"

const runsOf = (root: string) => readdirSync(join(root, ".flows/runs"))

test("forget refuses while a run waits, then removes every trace and keeps the figures", (t) => {
  const p = hiring(t)
  assert.equal(p.cli(["run", "screen", "candidate=CAN-1", `contact=${EMAIL}`]).code, 3)
  const [run] = runsOf(p.root)

  const busy = p.cli(["records", "forget", "CAN-1", "--yes"])
  assert.equal(busy.code, 1)
  assert.match(busy.err, /not finished/)
  assert.ok(existsSync(join(p.root, ".flows/records/candidate/CAN-1.md")))

  p.ok("decide", run!, "approve")
  const stats = JSON.parse(p.ok("stats", "--json")).total
  const spent = p.ok("limits", "--json")
  mkdirSync(join(p.root, "letters"))
  writeFileSync(join(p.root, "letters/offer.md"), `Dear ${NAME},`)

  const asked = p.cli(["records", "forget", "can-1"])
  assert.equal(asked.code, 1)
  assert.match(asked.out, /searched for: record id "CAN-1".*name "Ann Smithson"/)
  assert.match(asked.out, /emptied: 1 run/)
  assert.match(asked.out, /NOT changed[\s\S]*letters\/offer\.md/)
  assert.match(asked.out, /out of reach[\s\S]*git history/)
  assert.ok(existsSync(join(p.root, ".flows/records/candidate/CAN-1.md")), "nothing without a yes")

  assert.match(p.ok("records", "forget", "CAN-1", "--yes"), /forgot CAN-1/)
  assert.deepEqual(holding(p.root, NAME), [])
  assert.deepEqual(holding(p.root, EMAIL), [])
  assert.match(readFileSync(join(p.root, ".flows/records/forgotten.jsonl"), "utf8"), /"id":"CAN-1".*"by":"owner"/)
  assert.match(p.ok("verify"), new RegExp(run!))
  assert.deepEqual(JSON.parse(p.ok("stats", "--json")).total, stats)
  assert.equal(p.ok("limits", "--json"), spent)
  assert.match(p.ok("status", run!), /succeeded/)
  p.ok("records", "check")
  assert.match(p.cli(["records", "forget", "CAN-1", "--yes"]).err, /already forgotten/)
  assert.match(p.ok("record", "new", "candidate", "name=Bo Larsen"), /created CAN-2/)
})

test("an interrupted forget is run again and finishes", (t) => {
  const p = hiring(t)
  assert.equal(p.cli(["run", "screen", "candidate=CAN-1"]).code, 3)
  const [run] = runsOf(p.root)
  p.ok("decide", run!, "approve")
  // As if the host had died after the journal was rewritten and before the folder was emptied.
  const left = join(p.root, ".flows/runs", run!, "nodes/think/1/left.txt")
  stubRun(p.root, run!, [needle("name", NAME)!], { at: new Date().toISOString(), by: "owner" })
  mkdirSync(join(left, ".."), { recursive: true })
  writeFileSync(left, "some bytes of a scan")
  p.ok("records", "forget", "CAN-1", "--yes")
  assert.ok(!existsSync(left))
  assert.deepEqual(holding(p.root, EMAIL), [])
})

test("about finds and exports, retention lists and purges", (t) => {
  const p = hiring(t)
  p.ok("record", "set", "CAN-1", "--status", "rejected")
  assert.match(p.ok("records", "due-to-delete"), /no record is past/)
  const out = p.ok("records", "about", "smithson", "--out", "about.json")
  assert.match(out, /records: 1[\s\S]*CAN-1/)
  const found = JSON.parse(readFileSync(join(p.root, "about.json"), "utf8"))
  assert.deepEqual(found.records[0].personal, ["name", "email"])

  const log = join(p.root, ".flows/records/candidate/CAN-1.log.jsonl")
  writeFileSync(log, readFileSync(log, "utf8").replaceAll(/"at":"\d{4}/g, '"at":"2000'))
  assert.match(p.ok("records", "due-to-delete"), /CAN-1 +candidate/)
  assert.match(p.ok("digest"), /records past their keep_for: 1/)
  assert.equal(p.cli(["records", "purge"]).code, 1)
  assert.match(p.ok("records", "purge", "--yes"), /forgot CAN-1/)
})

test("a title nobody marked empties nothing by itself", (t) => {
  const p = hiring(t)
  p.write(".flows/kinds/ticket.yaml", "version: 1\nname: ticket\nprefix: TIC\nstatuses: [ { id: open } ]\nfields:\n  email: { type: string, personal: true }\n  code: { type: string, personal: true }\n")
  p.write(".flows/flows/note.yaml", "version: 1\ninputs:\n  about: { type: string }\nnodes:\n  keep: { type: set, values: { v: \"{{ inputs.about }}\" } }\n")
  p.ok("record", "new", "ticket", "title=Refund", "email=zed@example.org", "code=abc")
  p.ok("run", "note", "about=How a Refund works for abc")
  p.ok("run", "note", "about=zed@example.org asked")
  mkdirSync(join(p.root, "docs"))
  writeFileSync(join(p.root, "docs/policy.md"), "Refund within 30 days")
  const out = p.cli(["records", "forget", "TIC-1"]).out
  assert.match(out, /not enough by itself[^\n]*code "abc"[^\n]*title "Refund"/)
  assert.match(out, /emptied: 1 run/)
  assert.match(out, /may mention it, left alone:[\s\S]*\.flows\/runs\/[\s\S]*docs\/policy\.md/)
  p.ok("records", "forget", "TIC-1", "--yes")
  assert.deepEqual(holding(p.root, "zed@example.org"), [])
  assert.ok(holding(p.root, "How a Refund works").length)
})

test("a value many records share empties nothing by itself", (t) => {
  const p = hiring(t)
  for (const name of ["Cy One", "Di Two", "Ed Three"]) p.ok("record", "new", "candidate", `name=${name}`, "email=office@example.org")
  p.ok("record", "set", "CAN-1", "email=office@example.org")
  const out = p.cli(["records", "forget", "CAN-2"]).out
  assert.match(out, /not enough by itself[^\n]*email "office@example\.org"/)
})

test("--cancel ends the runs that hold the person first, and names them", (t) => {
  const p = hiring(t)
  assert.equal(p.cli(["run", "screen", "candidate=CAN-1"]).code, 3)
  const [run] = runsOf(p.root)
  assert.match(p.cli(["records", "forget", "CAN-1", "--yes"]).err, /add --cancel to cancel/)
  const asked = p.cli(["records", "forget", "CAN-1", "--cancel"])
  assert.match(asked.out, new RegExp(`cancelled first: 1 run\\(s\\) not finished\\n  ${run}  screen`))
  assert.match(p.ok("status", run!), /waiting/)
  assert.match(p.ok("records", "forget", "CAN-1", "--cancel", "--yes"), /forgot CAN-1/)
  assert.match(p.ok("status", run!), /cancelled/)
  assert.deepEqual(holding(p.root, EMAIL), [])
  assert.match(p.ok("verify"), new RegExp(run!))
})

test("about names the knowledge files and evaluation results apart", (t) => {
  const p = hiring(t)
  p.write(".flows/knowledge/handbook.yaml", "paths: [handbook/*.md]\n")
  for (const [path, text] of [["handbook/team.md", `Ask ${NAME}.`], [".flows/evals/results/screen/1.json", JSON.stringify({ said: NAME })], ["notes.txt", NAME]]) p.write(path!, text!)
  const out = p.ok("records", "about", NAME, "--out", "about.json")
  assert.match(out, /knowledge files: 1\n  handbook\/team\.md\nevaluation cases and results: 1\n  \.flows\/evals\/results\/screen\/1\.json\nother files: 1\n  notes\.txt/)
  assert.deepEqual(JSON.parse(readFileSync(join(p.root, "about.json"), "utf8")).knowledge, ["handbook/team.md"])
})
