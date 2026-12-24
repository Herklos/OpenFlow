import assert from "node:assert/strict"
import { test } from "node:test"
import { drive, open, rejectFirst, repo, statuses, succeeded, writes } from "./helpers.ts"

test("release: checks, a rejected draft, saved notes and a tag", async () => {
  const project = repo()
  const { engine, fake } = await open(project, { review: rejectFirst(1), notes: () => "# v1.0.0" })
  const { run } = await drive(engine, "release", { version: "v1.0.0", check: "true" }, { approve: ["tag"] })
  succeeded(run)
  assert.equal(run.outputs!.tagged, true)
  assert.equal(project.git("describe", "--tags"), "v1.0.0")
  assert.equal(project.list("docs/releases").length, 1)
  assert.match(fake.calls.find((c) => c.node === "notes")!.prompt, /start/)
})

test("release: notes only, and a failing check stops before any agent", async () => {
  const project = repo()
  const { engine, fake } = await open(project)
  const first = await drive(engine, "release", { version: "v1.0.0", check: "true" }, { approve: ["notes"] })
  succeeded(first.run)
  assert.equal(project.git("tag"), "")
  const before = fake.calls.length
  const second = await drive(engine, "release", { version: "v1.0.1", check: "echo broken; false" })
  assert.equal(second.run.status, "failed")
  assert.match(second.run.error!.message, /broken/)
  assert.equal(fake.calls.length, before)
})

test("release: three rejections go to a person", async () => {
  const project = repo()
  const { engine } = await open(project, { review: rejectFirst(9) })
  const { run } = await drive(engine, "release", { version: "v1.0.0", check: "true" }, { stuck: ["stop"] })
  succeeded(run)
  assert.equal(statuses(run).tag, "skipped")
})

test("incident-triage: report, then a fix only when asked", async () => {
  for (const answer of ["done", "fix"]) {
    const project = repo()
    const { engine } = await open(project, { build: writes("fix.txt", () => "fixed\n"), critique: rejectFirst(1) })
    const answers = { approve: ["approve", "merge"], follow: [answer] }
    const { run } = await drive(engine, "incident-triage", { incident: "500 on login", check: "true" }, answers)
    succeeded(run)
    assert.equal(project.list("docs/incidents").length, 1)
    assert.equal(statuses(run).fix, answer === "fix" ? "succeeded" : "skipped")
  }
})

test("deploy: nothing runs without the person, and the stub says what to configure", async () => {
  const project = repo()
  const { engine } = await open(project)
  const cancelled = await drive(engine, "deploy", { target: "staging" }, { gate: ["cancel"] })
  succeeded(cancelled.run)
  assert.equal(statuses(cancelled.run).deploy, "skipped")
  const stub = await drive(engine, "deploy", { target: "staging" }, { gate: ["deploy"] })
  assert.equal(stub.run.status, "failed")
  assert.match(stub.run.error!.message, /deploy is not configured/)
})

test("deploy: a rejected verification asks the person again, then records", async () => {
  const project = repo({ ".flows/scripts/deploy.sh": "echo \"$TARGET $COMMIT\" >> deployed.log\n" })
  const { engine } = await open(project, { verify: rejectFirst(1) })
  const { run, asked } = await drive(engine, "deploy", { target: "staging" }, { gate: ["deploy", "deploy"], accept: ["record"] })
  succeeded(run)
  assert.deepEqual(asked.map((a) => a.node), ["gate", "gate", "accept"])
  assert.equal(project.read("deployed.log").trim().split("\n").length, 2)
  assert.equal(project.list("docs/deployments").length, 1)
})
