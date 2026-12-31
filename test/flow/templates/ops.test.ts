import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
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
    const { run } = await drive(engine, "incident-triage", { incident: "500 on login", check: "true", proven: false }, answers)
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

test("release: another repository gets the notes and the tag, and this one is left as it was", async () => {
  const project = repo()
  const site = join(project.base, "site")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: site, encoding: "utf8" }).trim()
  mkdirSync(site)
  git("init", "-q", "-b", "main")
  for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["tag.gpgsign", "false"]]) git("config", key!, value!)
  writeFileSync(join(site, "only-here.txt"), "x\n")
  git("add", "-A")
  git("commit", "-qm", "the first of the site")
  project.write(".flows/config.yaml", `${project.read(".flows/config.yaml")}\nrepositories:\n  site: { path: ../site }\n`)
  project.git("add", "-A")
  project.git("commit", "-qm", "name the site")
  const before = project.git("rev-parse", "HEAD")
  const { engine, fake } = await open(project)
  const { run } = await drive(engine, "release", { version: "v1.0.0", check: "test -f only-here.txt", repository: "site" }, { approve: ["tag"] })
  succeeded(run)
  assert.equal(run.outputs!.tagged, true)
  assert.equal(git("tag"), "v1.0.0")
  assert.match(git("show", "--name-only", "--format=", "v1.0.0^{commit}"), /^docs\/releases\/.*v1-0-0\.md$/)
  assert.match(fake.calls.find((c) => c.node === "notes")!.prompt, /the first of the site/)
  assert.equal(project.git("rev-parse", "HEAD"), before)
  assert.equal(project.git("tag"), "")
})
