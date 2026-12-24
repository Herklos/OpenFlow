// make-flow and change-flow end to end, with a scripted model that gets it wrong before it gets it right.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { project, temp } from "./helpers.ts"

const FLOW = `version: 1
title: Tidy notes
nodes:
  list: { type: file, action: list, path: notes }
  ask: { type: human, prompt: "File {{ len(nodes.list.output) }} notes?", options: [ { id: file, label: File them }, { id: leave, label: Leave them, recommended: true } ] }
  done: { type: set, values: { filed: "{{ len(nodes.list.output) }}" } }
edges:
  - list -> ask
  - { from: ask, to: done, when: "output.choice == 'file'" }
`
const TEST = `version: 1
cases:
  - name: filed when a person says so
    nodes: { ask: { choice: file } }
    expect: { path: [list, ask, done] }
`

// Which attempt this is follows from what the last check said.
const MODEL = `
import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
const prompt = readFileSync(0, "utf8")
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const flow = ${JSON.stringify(FLOW)}
const test = ${JSON.stringify(TEST)}
let reply = "What should happen?"
if (prompt.includes("Plan an OpenFlow flow")) reply = { plan: "1. A person says whether to file the notes.", calls: "0" }
else if (prompt.includes("Write the OpenFlow files")) {
  const changing = prompt.includes("This changes the flow")
  if (changing) {
    write("flow-draft/flows/tidy-notes.yaml", flow.replace("File them", "File them now"))
  } else if (prompt.includes("openflow test tidy-notes says")) {
    write("flow-draft/tests/tidy-notes.yaml", test)
  } else if (prompt.includes("openflow validate says")) {
    write("flow-draft/flows/tidy-notes.yaml", flow)
    write("flow-draft/tests/tidy-notes.yaml", test.replace("done] }", "nowhere] }"))
  } else if (prompt.includes("is not allowed")) {
    write("flow-draft/flows/tidy-notes.yaml", flow.replace("list -> ask", "list -> missing"))
    const { rmSync } = await import("node:fs")
    rmSync("flow-draft/config.yaml")
  } else write("flow-draft/config.yaml", "version: 1")
  reply = { summary: "Asks before filing the notes." }
} else if (prompt.includes('"brief"')) reply = { brief: "File the notes when I say so." }
process.stdout.write(typeof reply === "string" ? reply : JSON.stringify(reply))
`

test("a flow is made, fixed until it passes, accepted and then changed", { skip: sandboxStatus({ network: "allow" } as never) === "unavailable" }, (t) => {
  const p = project(t)
  const model = temp(t, { "model.mjs": MODEL })
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: p.dir, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  const cli = (code: number, ...args: string[]) => {
    const r = p.cli(...args)
    assert.equal(r.code, code, `openflow ${args.join(" ")}\n${r.out}${r.err}`)
    return r.out
  }
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@openflow.invalid")
  cli(0, "init", "--pack", "flow-maker", "--provider", "mock")
  const config = p.read(".flows/config.yaml").replace("default_provider: mock", "default_provider: fake")
    .replace("providers:\n", `providers:\n  fake: { type: command, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(`${model.dir}/model.mjs`)}], prompt: stdin, result: text, sandbox: false }\n`)
  p.write(".flows/config.yaml", config)

  const early = p.cli("run", "make-flow", "want=Tidy my notes")
  assert.equal(early.code, 1)
  assert.match(early.out + early.err, /git init|git add \.flows/)
  git("add", "-A")
  git("commit", "-q", "-m", "start")

  cli(3, "run", "make-flow", "want=Tidy my notes")
  cli(3, "decide", "last", "done")
  cli(3, "decide", "last", "done")
  const run = cli(3, "decide", "last", "write")
  assert.match(run, /write\/check started \(visit 4\)/, "a refused file, an invalid flow and a failing test each went back")
  const summary = cli(0, "needs")
  assert.match(summary, /openflow validate and openflow test/)
  assert.match(summary, /### tidy-notes/)
  assert.equal(p.has(".flows/flows/tidy-notes.yaml"), false, "nothing is added before a person accepts")
  const made = cli(0, "decide", "last", "merge")
  assert.equal(p.read(".flows/flows/tidy-notes.yaml"), FLOW, made)
  assert.equal(p.has(".flows/config.yaml") && p.read(".flows/config.yaml"), config)
  assert.equal(p.has("flow-draft"), false)
  assert.match(cli(0, "records", "flow-request"), /FLW-1\s+added/)

  git("add", "-A")
  git("commit", "-q", "-m", "records")
  cli(3, "run", "change-flow", "flow=tidy-notes", "change=Say yes")
  cli(3, "decide", "last", "done")
  cli(3, "decide", "last", "done")
  cli(3, "decide", "last", "write")
  const changed = cli(0, "needs")
  assert.match(changed, /tidy-notes, as it was/)
  assert.match(changed, /\+.*File them now/)
  cli(0, "decide", "last", "merge")
  assert.match(p.read(".flows/flows/tidy-notes.yaml"), /File them now/)
})
