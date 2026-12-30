// What else holds a person: the queue value, titles, saved attachments, files given to an agent, a conversation,
// proposals, evaluation cases and results, and the keys a poll has seen.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { hiddenKey } from "../../../src/flow/privacy/match.ts"
import { EMAIL, hiring, holding, NAME } from "./fixture.ts"

const APPLY = `version: 1
one_at_a_time: "{{ inputs.who }}"
inputs:
  who: { type: string, required: true }
nodes:
  mail: { type: file, action: read, path: inbox/application.eml }
  sort: { type: agent, prompt: "Sort {{ inputs.who }}", attach: ["{{ nodes.mail.output.attachments }}", inbox/scan.pdf] }
  draft: { type: agent, prompt: "Write to {{ inputs.who }}", proposals: { count: 2, pick: first_valid, check: "true" } }
  talk: { type: chat, prompt: "Discuss {{ inputs.who }}", opens: person }
edges: [mail -> sort, sort -> draft, draft -> talk]
`

const CASES = `version: 1
flow: apply
node: sort
cases:
  - name: theirs
    inputs: { who: ${EMAIL} }
    checks: ["output.text != ''"]
  - name: someone else
    inputs: { who: bo@example.org }
    checks: ["output.text != ''"]
`

test("forget clears every place a run keeps a person, and takes cases out only when told", (t) => {
  const p = hiring(t)
  p.write(".flows/flows/apply.yaml", APPLY)
  const attached = Buffer.from(`Curriculum of ${NAME}`).toString("base64")
  p.write("inbox/application.eml", [`From: ${NAME} <${EMAIL}>`, `Subject: Application of ${NAME}`, "Content-Type: multipart/mixed; boundary=b", "", "--b", "", "Hello.", "--b",
    "Content-Type: text/plain", "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${NAME}.txt"`, "", attached, "--b--"].join("\r\n"))
  // A scan: nothing in it can be searched.
  p.write("inbox/scan.pdf", "%PDF-1.4 \u0001")
  assert.equal(p.cli(["run", "apply", `who=${EMAIL}`]).code, 3)
  const [run] = readdirSync(join(p.root, ".flows/runs"))
  assert.equal(p.cli(["say", run!, "talk", `Call ${NAME} back`]).code, 3)
  p.ok("decide", run!, "done")
  p.write("docs/example.md", "An id looks like CAN-1.")
  p.write(".flows/evals/apply-sort.yaml", CASES)
  p.write(".flows/evals/results/apply-sort-1.json", JSON.stringify({ answer: `Hire ${NAME}` }))
  const polled = (keys: string[]) => JSON.stringify({ polls: { one: { flow: "apply", connection: "mail", seen: keys } }, pending: { r: { flow: "apply", inputs: { who: EMAIL } } } })
  p.write(".flows/state/polls.json", polled([EMAIL, "m-2"]))
  const refused = (who: string) => ({ flow: "apply", inputs: { who }, why: "too many", at: "2026-01-01T00:00:00Z", after: "r-1" })
  p.write(".flows/state/refused.json", JSON.stringify({ starts: [refused(EMAIL), refused("someone@else.invalid")] }))
  assert.ok(holding(p.root, NAME).length > 2)

  const shown = p.cli(["records", "forget", "CAN-1"]).out
  assert.match(shown, /evaluation cases[\s\S]*apply-sort\.yaml  theirs\n/)
  assert.match(shown, /inbox\/scan\.pdf  matched: given to an agent in r-/)
  assert.match(shown, /inbox\/application\.eml  matched: .*name/)
  assert.doesNotMatch(shown, /example\.md/)

  const out = p.ok("records", "forget", "CAN-1", "--yes")
  assert.match(out, /still to do by hand: .*apply-sort\.yaml/)
  assert.match(readFileSync(join(p.root, ".flows/evals/apply-sort.yaml"), "utf8"), /theirs/)
  // Titles, the queue value, attachments, prompts, the conversation and the proposals were in the run.
  assert.deepEqual(holding(p.root, NAME), [])
  assert.deepEqual(holding(p.root, EMAIL), [".flows/evals/apply-sort.yaml"])
  assert.deepEqual(readdirSync(join(p.root, ".flows/runs", run!)), ["events.ndjson"])
  assert.ok(!existsSync(join(p.root, ".flows/evals/results/apply-sort-1.json")))
  const { polls, pending } = JSON.parse(readFileSync(join(p.root, ".flows/state/polls.json"), "utf8"))
  assert.deepEqual([polls.one.seen, pending], [[hiddenKey(EMAIL), "m-2"], {}])
  assert.deepEqual(JSON.parse(readFileSync(join(p.root, ".flows/state/refused.json"), "utf8")).starts, [refused("someone@else.invalid")])
  assert.ok(p.ok("verify").includes(run!))
  assert.match(p.ok("status", run!), /succeeded/)
})

test("--cases removes the matching cases and leaves the others", (t) => {
  const p = hiring(t)
  p.write(".flows/flows/apply.yaml", APPLY)
  p.write(".flows/evals/apply-sort.yaml", CASES)
  assert.match(p.ok("records", "forget", "CAN-1", "--yes", "--cases"), /removed 1 evaluation case/)
  const left = readFileSync(join(p.root, ".flows/evals/apply-sort.yaml"), "utf8")
  assert.match(left, /someone else/)
  assert.doesNotMatch(left, /theirs|ann\.s@/)
})
