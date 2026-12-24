// Reading commands and what they print for a program.
import assert from "node:assert/strict"
import { test } from "node:test"
import { ASK, project } from "./helpers.ts"

test("every reading command takes --json", (t) => {
  const p = project(t, { ask: ASK })
  p.cli(["run", "ask"])
  const json = (...args: string[]) => {
    const done = p.cli([...args, "--json"])
    assert.equal(done.err.includes("Unknown option"), false, `${args.join(" ")}: ${done.err}`)
    return JSON.parse(done.out)
  }
  assert.equal(json("runs").runs[0].flow, "ask")
  assert.equal(json("runs", "--status", "failed").runs.length, 0)
  assert.equal(json("needs").needs[0].node, "ask")
  assert.equal(json("status", "last").needs.length, 1)
  assert.equal(json("list").flows[0].name, "ask")
  assert.equal(json("show", "ask").flow.def.name, "ask")
  assert.deepEqual(json("files", "last").files, [])
  assert.equal(json("verify").runs[0].ok, true)
  assert.deepEqual(json("roles").roles, [])
  assert.ok(json("packs").builtin.length)
  assert.deepEqual(json("rules").rules, [])
  assert.ok(json("doctor").checks.length)
  for (const args of [["limits"], ["kinds"], ["records"], ["domains"], ["stats"], ["connections"], ["digest"], ["eval"]]) json(...args)
})
