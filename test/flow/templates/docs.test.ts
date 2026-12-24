import assert from "node:assert/strict"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, statuses, succeeded, type Repo } from "./helpers.ts"

const saved = (project: Repo, dir: string) => {
  const files = project.list(dir)
  assert.equal(files.length, 1, `${dir}: ${files.join()}`)
  assert.equal(project.git("status", "--porcelain", "--", dir), "", "the document is committed")
  return project.read(`${dir}/${files[0]}`)
}

test("decision-record: critique loop, a note from a person, then the file is committed", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { critique: rejectFirst(1), draft: (_r, call) => `# Decision ${call}` })
  const { run } = await drive(engine, "decision-record", { request: "Which database?" }, { approve: [{ choice: "changes", note: "name the cost" }, "approve"] })
  succeeded(run)
  assert.equal(saved(project, "docs/decisions"), "# Decision 3\n")
  assert.match(fake.calls.filter((c) => c.node === "draft")[2]!.prompt, /name the cost/)
  assert.equal(run.outputs!.approved, true)
})

test("decision-record: a fourth rejection goes to a person", async () => {
  const project = repo()
  const { engine } = await open(project, { critique: rejectFirst(9) })
  const { run } = await drive(engine, "decision-record", { request: "x" }, { stuck: ["stop"] })
  succeeded(run)
  assert.equal(statuses(run).save, "skipped")
})

test("decision-record: a folder outside the project is refused", async () => {
  const project = repo()
  const { engine } = await open(project)
  const { run } = await drive(engine, "decision-record", { request: "x", dir: "../out" }, { approve: ["approve"] })
  assert.equal(run.status, "failed")
  assert.match(run.error!.message, /not a folder inside the project/)
})

test("roadmap-plan: the document checks send a bad plan back", async () => {
  const project = repo()
  const bad = "# Plan\n## Epic: Search\nDate: 2026-01-01\nDepends on: Index\n## Index\nDate: 2026-02-01\n"
  const fixed = "# Plan\n## Epic: Search\nAcceptance: finds a word\nDate: 2026-03-01\nDepends on: Index\n## Index\nDate: 2026-02-01\n"
  const { engine, fake } = await open(project, { draft: (_r, call) => (call === 1 ? bad : fixed) })
  const { run } = await drive(engine, "roadmap-plan", { goal: "Search" }, { approve: ["approve"] })
  succeeded(run)
  const second = fake.calls.filter((c) => c.node === "draft")[1]!.prompt
  assert.match(second, /has no "Acceptance:"/)
  assert.match(second, /is dated before "Index"/)
  assert.equal(saved(project, "docs/roadmap"), fixed)
})

test("product-discovery saves a brief built from the research", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { research: () => "users want export", critique: rejectFirst(1) })
  const { run } = await drive(engine, "product-discovery", { question: "What next?" }, { approve: ["approve"] })
  succeeded(run)
  assert.match(fake.calls.find((c) => c.node === "draft")!.prompt, /users want export/)
  saved(project, "docs/discovery")
})

test("roadmap-review, spike and audit save only what a person accepts", async () => {
  const cases = [
    { flow: "roadmap-review", inputs: {}, node: "approve", yes: "accept", no: "dismiss", dir: "docs/reviews" },
    { flow: "spike", inputs: { question: "why?" }, node: "approve", yes: "approve", no: "reject", dir: "docs/spikes" },
    { flow: "audit", inputs: { subject: "auth" }, node: "approve", yes: "approve", no: "reject", dir: "docs/audits" },
  ]
  for (const c of cases) {
    for (const answer of [c.yes, c.no]) {
      const project = repo()
      const { engine } = await open(project)
      const { run } = await drive(engine, c.flow, c.inputs, { [c.node]: [answer] })
      succeeded(run)
      assert.equal(project.list(c.dir).length, answer === c.yes ? 1 : 0, `${c.flow} ${answer}`)
    }
  }
})

test("spike and audit: a note sends the agent back", async () => {
  for (const [flow, inputs, node] of [["spike", { question: "why?" }, "investigate"], ["audit", { subject: "auth" }, "audit"]] as const) {
    const project = repo()
    const { engine, fake } = await open(project)
    const { run } = await drive(engine, flow, inputs, { approve: [{ choice: "changes", note: "look at the logs" }, "approve"] })
    succeeded(run)
    assert.match(fake.calls.filter((c) => c.node === node)[1]!.prompt, /look at the logs/)
  }
})

test("the weekly review has a Monday cron trigger", async () => {
  const project = repo()
  const { engine } = await open(project)
  const { run } = await drive(engine, "roadmap-review", {}, { approve: ["dismiss"] })
  assert.deepEqual(run.def.triggers, [{ type: "schedule", cron: "0 9 * * 1", inputs: {} }])
})
