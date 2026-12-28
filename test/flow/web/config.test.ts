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

test("the page reads converters, saves the calendar and never a converter", async () => {
  const p = project({ review: FLOW })
  const file = join(p.root, ".flows/config.yaml")
  writeFileSync(file, 'version: 1\nconverters:\n  pdf: [my-reader, "{file}"]\ncalendar:\n  days: [mon-fri] # the office\n  holidays: [2026-12-25]\n')
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/config")).json
  assert.deepEqual(got.converters, { pdf: ["my-reader", "{file}"] })
  assert.deepEqual(got.calendar, { days: ["mon", "tue", "wed", "thu", "fri"], holidays: ["2026-12-25"], hours: null })
  const post = (body: object) => call(web, "/api/flow/config", { method: "POST", body })
  assert.match((await post({ base: got.base, converters: { pdf: ["rm", "{file}"] } })).body, /by hand/)
  assert.equal((await post({ base: got.base, calendar: { days: ["someday"] } })).status, 422)
  const saved = await post({ base: got.base, calendar: { days: ["mon-fri"], holidays: ["2027-01-01"], hours: "09:00-18:00" } })
  assert.equal(saved.status, 200, saved.body)
  assert.equal(saved.json.calendar.hours, "09:00-18:00")
  assert.match(readFileSync(file, "utf8"), /# the office[\s\S]*2027-01-01/)
  assert.match(readFileSync(file, "utf8"), /my-reader/)
  assert.equal((await post({ base: saved.json.base, calendar: null })).json.calendar, null)
})

test("the page asks for the calendar address, and makes its key in write mode only", async () => {
  const p = project({ review: FLOW })
  mkdirSync(join(p.root, ".flows/domains"), { recursive: true })
  writeFileSync(join(p.root, ".flows/domains/office.yaml"), "version: 1\nflows: [review]\n")
  const reader = await serve(p.root, false)
  const url = "/api/flow/domains/office/calendar"
  assert.deepEqual((await call(reader, url)).json, { made: null, address: null })
  assert.equal((await call(reader, url, { method: "POST", body: {} })).status, 403)
  const web = await serve(p.root)
  assert.equal((await call(web, "/api/flow/domains/nowhere/calendar")).status, 404)
  const made = (await call(web, url, { method: "POST", body: {} })).json
  assert.match(made.address, /^\/calendar\/office\.ics\?key=.{20,}/)
  assert.equal((await call(web, url)).json.address, "/calendar/office.ics")
  assert.equal((await fetch(`http://127.0.0.1:${web.port}${made.address}`)).status, 200)
})

test("the page sets the time zone, and takes it away again", async () => {
  const p = project({ review: FLOW })
  const file = join(p.root, ".flows/config.yaml")
  writeFileSync(file, CONFIG)
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/config")).json
  assert.equal(got.timezone_machine, true)
  const post = (body: object) => call(web, "/api/flow/config", { method: "POST", body })
  const wrong = await post({ base: got.base, timezone: "Paris" })
  assert.equal(wrong.status, 422)
  assert.match(wrong.body, /Europe\/Paris/)
  const saved = (await post({ base: got.base, timezone: "Asia/Tokyo" })).json
  assert.deepEqual([saved.timezone, saved.timezone_machine], ["Asia/Tokyo", false])
  assert.match(readFileSync(file, "utf8"), /# keep me[^]*timezone: Asia\/Tokyo/)
  assert.equal((await post({ base: saved.base, timezone: null })).json.timezone_machine, true)
})

test("who may review whom and when a cap warns are read and saved, comments kept", async () => {
  const p = project({ review: FLOW })
  const file = join(p.root, ".flows/config.yaml")
  writeFileSync(file, CONFIG)
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/config")).json
  assert.equal(got.independence, "maker")
  const post = (body: object) => call(web, "/api/flow/config", { method: "POST", body })
  assert.equal((await post({ base: got.base, independence: "none" })).status, 400)
  // The default is not written where nothing was.
  assert.equal((await post({ base: got.base, independence: "maker" })).json.base, got.base)
  const saved = await post({ base: got.base, independence: "model" })
  assert.equal(saved.json.independence, "model")
  assert.equal((await post({ base: saved.json.base, independence: "maker" })).json.independence, "maker")

  const limits = (await call(web, "/api/flow/limits")).json
  assert.equal(limits.warn_at, 0.8)
  const base = limits.rows.find((r: { level: string }) => r.level === "all").base
  const put = (body: object) => call(web, "/api/flow/limits", { method: "PUT", body })
  assert.equal((await put({ warn_at: 2, base })).status, 422)
  assert.equal((await put({ warn_at: "soon", base })).status, 400)
  const off = await put({ warn_at: 0, base })
  assert.equal(off.json.warn_at, 0, off.body)
  assert.equal((await put({ warn_at: 0.5, base })).status, 409)
  assert.match(readFileSync(file, "utf8"), /# keep me[\s\S]*warn_at: 0/)
})
