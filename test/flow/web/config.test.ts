import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { call, FLOW, project, serve } from "./helpers.ts"

const CONFIG = `version: 1 # keep me
# when nothing is sent
quiet: "22:00-07:00"
notify:
  - { on: [digest], at: "08:00", command: [mail-me] }
  - on: [digest] # the team
    at: "09:00"
    url: https://hooks.example.com/a
  - { on: [failed], url: https://hooks.example.com/failed }
`

test("the page reads and saves quiet, digest addresses and knowledge, never a command", async () => {
  const p = project({ review: FLOW })
  const file = join(p.root, ".flows/config.yaml")
  writeFileSync(file, CONFIG)
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/config")).json
  assert.equal(got.quiet, "22:00-07:00")
  assert.deepEqual(got.notify, [{ on: ["digest"], at: "08:00", command: true }, { on: ["digest"], at: "09:00", url: "https://hooks.example.com/a" }])
  const post = (body: object) => call(web, "/api/flow/config", { method: "POST", body })

  const command = await post({ base: got.base, notify: [{ on: ["digest"], at: "08:00", command: ["rm"] }] })
  assert.equal(command.status, 422)
  assert.match(command.body, /by hand/)
  assert.equal((await post({ base: got.base, quiet: "soon" })).status, 422)
  assert.equal((await post({ base: got.base, knowledge: { docs: { paths: [] } } })).status, 422)
  assert.equal(readFileSync(file, "utf8"), CONFIG)

  const saved = await post({ base: got.base, quiet: "23:00-06:00", notify: [{ on: ["digest"], at: "10:00", url: "https://hooks.example.com/a" }], knowledge: { docs: { paths: ["docs/**/*.md"] } } })
  assert.equal(saved.status, 200, saved.body)
  const text = readFileSync(file, "utf8")
  for (const kept of ["# keep me", "# when nothing is sent", "# the team", "command: [mail-me]", "hooks.example.com/failed", "23:00-06:00", "10:00", "docs/**/*.md"]) assert.ok(text.includes(kept), `${kept}\n${text}`)
  assert.equal((await post({ base: got.base, quiet: null })).status, 409)
  const cleared = await post({ base: saved.json.base, quiet: null, notify: [], knowledge: {} })
  assert.equal(cleared.status, 200, cleared.body)
  assert.deepEqual([cleared.json.quiet, cleared.json.notify.length, cleared.json.knowledge], [null, 1, {}])
})

test("a read-only server saves no config", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root, false)
  assert.equal((await call(web, "/api/flow/config", { method: "POST", body: { base: "", quiet: null } })).status, 403)
})

test("a source in a file of its own is named, and a save does not copy it into the config", async () => {
  const p = project({ review: FLOW })
  const file = join(p.root, ".flows/config.yaml")
  mkdirSync(join(p.root, ".flows/knowledge"), { recursive: true })
  writeFileSync(join(p.root, ".flows/knowledge/pack.yaml"), "paths: [packs/*.md]\n")
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/config")).json
  assert.deepEqual(got.knowledge_files, ["pack"])
  const saved = await call(web, "/api/flow/config", { method: "POST", body: { base: got.base, knowledge: { ...got.knowledge, docs: { paths: ["docs/*.md"] } } } })
  assert.equal(saved.status, 200, saved.body)
  assert.doesNotMatch(readFileSync(file, "utf8"), /packs\//)
  assert.deepEqual(Object.keys(saved.json.knowledge).sort(), ["docs", "pack"])
  assert.deepEqual(saved.json.knowledge_files, ["pack"])
})
