import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { project, start } from "../run/helpers.ts"
import { call, serve } from "./helpers.ts"

const WRITE = `version: 1
title: Write
inputs:
  topic: { type: string, required: true }
  due: { type: string, format: date }
triggers:
  - { type: schedule, cron: "0 9 * * 1", inputs: { topic: weekly } }
nodes:
  draft:
    type: agent
    provider: fake
    prompt: "{{ inputs.topic }}"
    output: { type: object, properties: { body: { type: string, title: Report, format: markdown } } }
`
const TEAM = `version: 1
flows: [write]
screens:
  - { id: new, type: form, intro: Say what, submit: Go }
  - { id: docs, type: documents, value: nodes.draft.output.body, name: inputs.topic }
  - { id: due, type: calendar, date: inputs.due }
  - { id: work, type: board, card: [ { title: Topic, value: inputs.topic } ] }
  - { id: home, type: dashboard, blocks: [ { screen: docs, width: half }, { screen: work } ] }
`

async function setup() {
  const p = project({ write: WRITE })
  p.write(".flows/domains/team.yaml", TEAM)
  p.fake.script = (request) => JSON.stringify({ body: `# Heading\n\nAbout **${request.prompt.split("\n")[0]}** [here](https://x.test).` })
  const engine = await p.engine()
  const first = await start(engine, "write", { topic: "moths", due: "2026-03-04" })
  await engine.idle(first)
  const second = await start(engine, "write", { topic: "owls" })
  await engine.idle(second)
  return { p, first, second, web: await serve(p.root) }
}

test("form, documents, calendar, dashboard and card values are served", async () => {
  const { first, second, web } = await setup()
  const get = async (path: string) => (await call(web, `/api/flow/screens/domain/team/${path}`)).json

  const form = await get("new")
  assert.deepEqual([form.flow, form.flow_title, form.intro, form.submit, Object.keys(form.inputs), form.inputs.due.format], ["write", "Write", "Say what", "Go", ["topic", "due"], "date"])
  assert.equal(form.recent.length, 2)

  const docs = await get("docs")
  assert.equal(docs.total, 2)
  assert.deepEqual(docs.documents.map((d: any) => d.title).sort(), ["moths", "owls"])
  assert.match(docs.documents[0].excerpt, /^Heading About \w+ here\.$/)
  assert.equal(docs.open.run, docs.documents[0].run)
  assert.deepEqual(docs.open.look, { title: "Report", format: "markdown" })
  const picked = await get(`docs?run=${first}`)
  assert.equal(picked.open.title, "moths")
  assert.match(picked.open.value, /^# Heading/)
  const gone = await get("docs?run=nope")
  assert.equal(gone.open, undefined)
  assert.equal(gone.problems[0].path, "run")

  const month = await get("due?month=2026-03")
  assert.deepEqual([month.from, month.to, month.undated], ["2026-02-23", "2026-04-05", 1])
  assert.deepEqual(month.items.map((i: any) => [i.run, i.day, i.waiting]), [[first, "2026-03-04", false]])

  const next = new Date(Date.now() + 40 * 86_400_000)
  const ahead = await get(`due?month=${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`)
  assert.ok(ahead.planned.length >= 4)
  assert.ok(ahead.planned.every((p: any) => p.flow === "write" && p.day >= ahead.from && p.day <= ahead.to && new Date(p.at).getDay() === 1))

  const board = await get("work")
  assert.deepEqual(board.card, [{ title: "Topic" }])
  const cards = board.columns.flatMap((c: any) => c.cards)
  assert.deepEqual(cards.find((c: any) => c.run === second).values, ["owls"])

  const home = await get("home")
  assert.deepEqual(home.blocks, [{ screen: "docs", width: "half", id: "docs", title: "Documents", type: "documents" }, { screen: "work", width: "full", id: "work", title: "Board", type: "board" }])

  for (const path of ["docs?run=..%2Fx", "due?month=2026-13", "due?month=soon"]) assert.equal((await call(web, `/api/flow/screens/domain/team/${path}`)).status, 400, path)
})

test("a domain file is read, validated and saved over the API", async () => {
  const p = project({ write: WRITE })
  p.write(".flows/domains/team.yaml", "version: 1\nflows: [gone]\n")
  const web = await serve(p.root)
  const sha = (text: string) => createHash("sha256").update(text).digest("hex")
  const file = join(p.root, ".flows/domains/team.yaml")
  const put = (name: string, body: unknown) => call(web, `/api/flow/domains/${name}`, { method: "PUT", body })

  const broken = (await call(web, "/api/flow/domains/team")).json
  assert.equal(broken.domain.valid, false)
  assert.equal(broken.source, "version: 1\nflows: [gone]\n")
  assert.equal(broken.hash, sha(broken.source))

  const checked = await call(web, "/api/flow/domains/team/validate", { method: "POST", body: { source: TEAM } })
  assert.deepEqual([checked.json.domain.valid, checked.json.domain.screens.length], [true, 5])
  assert.equal(readFileSync(file, "utf8"), broken.source)

  assert.equal((await put("team", { source: TEAM, base_hash: sha("old") })).json.error, "domain_changed")
  assert.equal((await put("team", { source: TEAM })).status, 409)
  const bad = await put("team", { source: "version: 1\nflows: []\n", base_hash: broken.hash })
  assert.deepEqual([bad.status, bad.json.error, bad.json.problems.length > 0], [422, "invalid_domain", true])
  const saved = await put("team", { source: TEAM, base_hash: broken.hash })
  assert.deepEqual([saved.status, saved.json.hash, saved.json.domain.valid], [200, sha(TEAM), true])
  assert.equal(readFileSync(file, "utf8"), TEAM)
  assert.equal((await put("A.b", { source: TEAM })).status, 400)

  writeFileSync(join(p.root, "outside.yaml"), TEAM)
  symlinkSync(join(p.root, "outside.yaml"), join(p.root, ".flows/domains/link.yaml"))
  assert.equal((await put("link", { source: TEAM, base_hash: sha(TEAM) })).json.error, "invalid_path")

  rmSync(join(p.root, ".flows/domains"), { recursive: true })
  assert.equal((await put("fresh", { source: TEAM })).status, 200)
  rmSync(join(p.root, ".flows/domains"), { recursive: true })
  mkdirSync(join(p.root, "elsewhere"))
  symlinkSync(join(p.root, "elsewhere"), join(p.root, ".flows/domains"))
  assert.equal((await put("fresh", { source: TEAM })).json.error, "invalid_path")

  const readOnly = await serve(p.root, false)
  assert.equal((await call(readOnly, "/api/flow/domains/x", { method: "PUT", body: { source: TEAM } })).status, 403)
})
