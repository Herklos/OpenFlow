import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { TestContext } from "node:test"
import { project } from "../cli/helpers.ts"

export const NAME = "Ann Smithson"
export const EMAIL = "ann.s@example.org"

export const CANDIDATE = `version: 1
name: candidate
prefix: CAN
title_field: name
keep_for: 30d
after: status
statuses: [ { id: applied }, { id: rejected, done: true } ]
fields:
  name: { type: string, personal: true }
  email: { type: string, format: email, personal: true }
  role: { type: string }
`

export const INTERVIEW = `version: 1
name: interview
prefix: INT
statuses: [ { id: planned } ]
fields:
  candidate: { type: link, kind: candidate }
`

export const SCREEN = `version: 1
inputs:
  candidate: { type: string, kind: candidate, required: true }
  contact: { type: string, personal: true }
nodes:
  read: { type: record, action: get, kind: candidate, record: "{{ inputs.candidate }}" }
  think: { type: agent, prompt: "Assess {{ nodes.read.output.fields.name }} {{ nodes.read.output.fields.email }}" }
  keep: { type: set, values: { last: "{{ nodes.read.output.fields.email }}" }, save: [last] }
  ask: { type: human, prompt: "Invite {{ nodes.read.output.title }}?" }
edges:
  - read -> think -> keep -> ask
`

export function hiring(t: TestContext) {
  const p = project(t, { screen: SCREEN }, [])
  p.write(".flows/config.yaml", "version: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock, cost_usd: 0.05 }\n")
  p.write(".flows/kinds/candidate.yaml", CANDIDATE)
  p.write(".flows/kinds/interview.yaml", INTERVIEW)
  const ok = (...args: string[]) => {
    const done = p.cli(args)
    assert.equal(done.code, 0, `${args.join(" ")}: ${done.err}${done.out}`)
    return done.out
  }
  ok("record", "new", "candidate", `name=${NAME}`, `email=${EMAIL}`, "role=cook")
  ok("record", "new", "interview", "title=First talk", "candidate=CAN-1")
  return { ...p, ok }
}

/** Every file below `.flows` that holds the text. */
export function holding(root: string, text: string): string[] {
  return readdirSync(join(root, ".flows"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && readFileSync(join(e.parentPath, e.name), "utf8").includes(text))
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1))
}
