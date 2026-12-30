import assert from "node:assert/strict"
import http from "node:http"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { loadConfig, loadDomains, loadFlows } from "../../../src/flow/def/index.ts"
import { resolveScreen, screenData, type ScreenData } from "../../../src/flow/screens/index.ts"
import type { Screen } from "../../../src/flow/types.ts"
import type { RunSummary, ScreenPayload } from "../../../src/flow/web/contract.ts"
import { createRunIndex } from "../../../src/flow/web/runs.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { project, start, until } from "../run/helpers.ts"
import { call, serve } from "./helpers.ts"

const BUILD = `version: 1
title: Build
inputs: { task: { type: string, required: true } }
nodes:
  build: { type: agent, provider: fake, title: Write the code, prompt: "SECRET-PROMPT {{ inputs.task }}" }
  ask: { type: human, prompt: "SECRET-QUESTION" }
edges: [ build -> ask ]
`
const FIX = `version: 1
title: Fix
inputs: { bug: { type: string, required: true } }
nodes:
  fix: { type: flow, flow: build, inputs: { task: "{{ inputs.bug }}" } }
triggers: [ { type: schedule, every: 1h, inputs: { bug: nightly } } ]
`
const TEAM = `version: 1
title: Team
flows: [fix, build]
screens:
  - { id: work, type: board, columns: [ { id: owls, when: "inputs.bug == 'owls'", nodes: [build] }, { id: building, nodes: [build] }, { id: you, status: [waiting] }, { id: done, status: [succeeded] } ] }
  - { id: map, type: graph }
  - { id: one, type: graph, flow: build }
  - { id: needs, type: needs }
  - { id: links, type: connectors }
  - { id: time, type: timeline }
  - { id: table, type: table, columns: [ { title: Bug, value: inputs.bug }, { title: Said, value: nodes.build.output.text } ] }
  - { id: figures, type: metrics, days: 3 }
`

async function setup() {
  const p = project({ build: BUILD, fix: FIX })
  p.write(".flows/domains/team.yaml", TEAM)
  p.fake.script = (request) => (request.prompt.includes("owls") ? "hang" : "x".repeat(500))
  const engine = await p.engine()
  const waiting = await start(engine, "fix", { bug: "moths" })
  await engine.idle(waiting)
  const running = await start(engine, "fix", { bug: "owls" })
  await until(() => p.fake.held.length)
  return { p, engine, waiting, running }
}

function data(root: string, runs?: RunSummary[]): ScreenData {
  const { config } = loadConfig(root)
  const flows = loadFlows(root, config)
  return screenData({ root, config, flows, domains: loadDomains(root, flows), runs: runs ?? createRunIndex(root).list(), now: Date.parse("2026-01-01T01:00:00Z") })
}

function show<T extends ScreenPayload["type"]>(d: ScreenData, id: string): Extract<ScreenPayload, { type: T }> {
  const def = d.domains[0]!.def!
  return resolveScreen(d, { kind: "domain", name: "team" }, def.screens.find((s) => s.id === id)!, def.flows) as Extract<ScreenPayload, { type: T }>
}

test("screens show a parent run as one card, at the node of its child", async () => {
  const { p, waiting, running } = await setup()
  const d = data(p.root)

  const board = show<"board">(d, "work")
  assert.deepEqual(board.columns.map((c) => [c.id, c.count]), [["owls", 1], ["building", 0], ["you", 1], ["done", 0]])
  const owls = board.columns[0]!.cards[0]!
  assert.equal(owls.run, running)
  assert.deepEqual(owls.active.map((a) => [a.node, a.title, a.status]), [["build", "Write the code", "running"]])
  assert.notEqual(owls.active[0]!.run, running)
  assert.equal(owls.waiting, false)
  const moths = board.columns[2]!.cards[0]!
  assert.equal(moths.run, waiting)
  assert.equal(moths.waiting, true)
  assert.equal(moths.duration_ms, 3_600_000)

  const needs = show<"needs">(d, "needs").needs
  assert.deepEqual(needs.map((n) => [n.flow, n.node, n.kind]), [["build", "ask", "human"]])

  const map = show<"graph">(d, "map")
  assert.ok(map.level === "domain")
  assert.deepEqual(map.edges, [{ from: "fix", to: "build", kind: "call", count: 2 }])
  assert.deepEqual(map.nodes.find((n) => n.id === "fix")!.runs, { total: 2, active: 1, waiting: 1, succeeded: 0, failed: 0 })
  const one = show<"graph">(d, "one")
  assert.ok(one.level === "flow")
  assert.deepEqual(one.nodes.map((n) => [n.id, n.runs.active, n.runs.waiting]), [["build", 1, 0], ["ask", 1, 1]])

  assert.equal(show<"timeline">(d, "time").bars.length, 2)
  const table = show<"table">(d, "table")
  assert.deepEqual(table.columns, [{ title: "Bug" }, { title: "Said" }])
  assert.equal(table.rows.find((r) => r.run === waiting)!.cells[0], "moths")

  const links = show<"connectors">(d, "links").items.find((f) => f.flow === "build")!
  assert.equal(links.state, "ok")
  assert.deepEqual(links.items.map((i) => [i.kind, i.name, i.state]), [["provider", "fake", "ok"]])
  assert.equal(show<"connectors">(d, "links").items.find((f) => f.flow === "fix")!.items.some((i) => i.kind === "trigger" && i.name === "every 1h"), true)

  for (const screen of d.domains[0]!.def!.screens) {
    assert.doesNotMatch(JSON.stringify(show(d, screen.id)), screen.id === "table" ? /SECRET/ : /SECRET|x{300}/, screen.id)
  }
})

test("connectors hide all of a notify url but its host and find binaries", () => {
  const p = project({ build: BUILD })
  p.write(".flows/flows/script.yaml", "version: 1\nnodes:\n  a: { type: script, file: ../../escape.sh }\n  b: { type: agent, prompt: x, skills: [gone] }\ntriggers: [ { type: git, branch: main }, { type: flow, flows: [build, gone], on: failed } ]\n")
  const d = data(p.root)
  d.config.providers.cli = { type: "command", command: ["no-such-binary-xyz"], prompt: "stdin", result: "text", env: {}, sandbox: false }
  d.config.default_provider = "cli"
  d.config.notify = [{ on: ["failed"], url: "https://user:pw@hooks.example.com/T0/secret" }, { on: ["needs"], command: ["sh", "-c", "secret"] }, { on: ["needs"], flows: ["other"], command: ["sh"] }]
  const payload = resolveScreen(d, { kind: "flow", name: "script" }, { id: "c", type: "connectors" }, ["script"]) as Extract<ScreenPayload, { type: "connectors" }>
  const items = Object.fromEntries(payload.items[0]!.items.map((i) => [i.name, i.state]))
  assert.equal(items["no-such-binary-xyz"], "missing")
  assert.equal(items.cli, "missing")
  assert.equal(items["../../escape.sh"], "problem")
  assert.equal(items["when build, gone failed"], "missing")
  assert.equal(items["git main"], "ok")
  assert.equal(items.gone, "missing")
  assert.equal(items["on failed: hooks.example.com"], "ok")
  assert.equal(items["on needs: sh"], "ok")
  assert.doesNotMatch(JSON.stringify(payload), /user:|pw@|T0\/|secret/)
})

test("a failing expression is reported in the payload and the screen still shows", async () => {
  const { p } = await setup()
  const d = data(p.root)
  const screen: Screen = { id: "t", type: "table", columns: [{ title: "Bad", value: "nope(1)" }, { title: "Flow", value: "run.flow" }] }
  const table = resolveScreen(d, { kind: "domain", name: "team" }, screen, ["fix"]) as Extract<ScreenPayload, { type: "table" }>
  assert.deepEqual(table.rows.map((r) => r.cells), [[null, "fix"], [null, "fix"]])
  assert.equal(table.problems.length, 1)
  assert.equal(table.problems[0]!.path, "columns.0.value")
})

test("hundreds of finished runs: capped cards, exact counts and figures", () => {
  const p = project({ build: BUILD })
  const runs: RunSummary[] = Array.from({ length: 400 }, (_, i) => ({
    id: `r-${i}`, flow: "build", status: i % 4 ? "succeeded" : "failed", trigger: "manual", usage: { cost_usd: 0.5 }, usage_total: { cost_usd: 0.5 }, def_hash: "", steps: {}, track: {}, nodes: {}, active: [],
    created_at: "2026-01-01T00:00:00Z", started_at: "2026-01-01T00:00:00Z", ended_at: `2026-01-01T00:00:0${i % 2 ? 2 : 4}Z`,
    error: i % 4 ? undefined : { code: "x", message: "boom ".repeat(100), node: "build" },
  }))
  const d = data(p.root, runs)
  // Summaries are enough: a full read would find no journal.
  d.run = () => { throw new Error("read a finished run") }
  d.needs = () => []
  const owner = { kind: "flow", name: "build" } as const
  const board = resolveScreen(d, owner, { id: "b", type: "board", columns: [] }, ["build"]) as Extract<ScreenPayload, { type: "board" }>
  assert.deepEqual(board.columns.map((c) => [c.id, c.count, c.cards.length]), [["queued", 0, 0], ["running", 0, 0], ["you", 0, 0], ["done", 300, 50], ["failed", 100, 50]])
  assert.equal(board.columns[4]!.cards[0]!.error!.length, 200)
  const figures = resolveScreen(d, owner, { id: "m", type: "metrics", days: 2 }, ["build"]) as Extract<ScreenPayload, { type: "metrics" }>
  assert.deepEqual([figures.total, figures.success_rate, figures.median_duration_ms, figures.cost_usd], [400, 0.75, 3000, 200])
  assert.equal(figures.per_day.length, 2)
  assert.equal(figures.per_day.reduce((n, day) => n + day.total, 0), 400)
})

test("domains and screens are served, and a domain file change announces `flows`", async () => {
  const { p, waiting } = await setup()
  const web = await serve(p.root)
  const domains = (await call(web, "/api/flow/domains")).json.domains
  assert.deepEqual(domains.map((d: any) => [d.name, d.valid, d.runs]), [["team", true, { total: 2, active: 1, waiting: 1 }]])
  const domain = (await call(web, "/api/flow/domains/team")).json
  assert.deepEqual(domain.flows.map((f: any) => [f.name, f.screens[0].type]), [["fix", "graph"], ["build", "graph"]])
  const board = (await call(web, "/api/flow/screens/domain/team/work")).json
  assert.equal(board.type, "board")
  assert.ok(board.columns.some((c: any) => c.cards.some((card: any) => card.run === waiting)))
  assert.equal((await call(web, "/api/flow/screens/flow/build/graph")).json.level, "flow")
  for (const path of ["domains/nope", "screens/domain/nope/work", "screens/domain/team/nope", "screens/other/team/work", "screens/flow/..%2Fx/graph"]) {
    assert.equal((await call(web, `/api/flow/${path}`)).status, 404, path)
  }

  const events: string[] = []
  const other = await startFlowWeb({ root: p.root })
  after(() => other.close())
  const req = http.get({ hostname: "127.0.0.1", port: other.port, path: "/api/flow/stream", headers: { authorization: `Bearer ${other.token}` } }, (res) => {
    res.on("data", (chunk) => events.push(...String(chunk).match(/^event: \w+/gm) ?? []))
  })
  req.on("error", () => {})
  after(() => req.destroy())
  await until(() => events.includes("event: hello"))
  writeFileSync(join(p.root, ".flows/domains/team.yaml"), `${TEAM}# changed\n`)
  await until(() => events.includes("event: flows"))
  req.destroy()
})

test("the map joins flows that hand each other records, where the status can fit", () => {
  const step = (fields: string, action = "update") => `  a: { type: record, action: ${action}, kind: task, ${action === "create" ? "" : 'record: TASK-1, '}fields: ${fields} }\n`
  const on = (trigger: string) => `triggers: [ { type: record, kind: task, ${trigger} } ]\n`
  const p = project({
    plan: `version: 1\nnodes:\n${step("{ title: One }", "create")}`,
    ready: `version: 1\nnodes:\n${step("{ status: ready }")}`,
    work: `version: 1\nnodes:\n${step("{ status: done }")}${on("when: record.status == 'ready'")}`,
    told: `version: 1\nnodes:\n${step("{ n: 1 }")}${on("on: changed")}`,
    fresh: `version: 1\nnodes:\n  a: { type: set, values: {} }\n${on("on: created")}`,
    any: `version: 1\nnodes:\n  a: { type: set, values: {} }\n${on("when: \"record.status == 'done' || record.n > 3\"")}`,
  })
  p.write(".flows/kinds/task.yaml", "version: 1\nprefix: TASK\nstatuses: [draft, ready, done]\nfields: { n: { type: number } }\n")
  p.write(".flows/domains/team.yaml", "version: 1\nflows: [plan, ready, work, told, fresh, any]\n")
  const run = (id: string, flow: string, trigger: string, cause?: string) => ({ id, flow, trigger, status: "succeeded", created_at: "2026-01-01T00:00:00Z", cause })
  const d = data(p.root, [run("r-1", "ready", "manual"), run("r-2", "work", "record", "r-1")] as unknown as RunSummary[])
  const map = show<"graph">({ ...d, run: (id: string) => (id === "r-2" ? { cause: { run: "r-1", depth: 1 } } : undefined) } as ScreenData, "graph")
  assert.ok(map.level === "domain")
  assert.ok(map.edges.every((e) => e.kind === "record" && e.records!.join() === "task"))
  assert.deepEqual(map.edges.map((e) => `${e.from} ${e.to} ${e.count}`).sort(), [
    "plan any 0", "plan fresh 0", "plan told 0", "plan work 0",
    "ready any 0", "ready told 0", "ready work 1",
    "told any 0", "told work 0",
    "work any 0", "work told 0",
  ])
})
