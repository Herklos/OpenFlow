// The skill a model writes flows from must stay true: its examples work and it names every node type and key.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { NODE_KEYS, NODE_TYPES } from "../../../src/flow/def/nodes.ts"
import { project } from "./helpers.ts"

const skill = readFileSync(join(import.meta.dirname, "../../../templates/packs/flow-maker/skills/openflow-authoring/SKILL.md"), "utf8")

test("the authoring skill is short and names every node type and its keys", () => {
  assert.ok(skill.split("\n").length < 350, "under 350 lines")
  for (const type of NODE_TYPES) {
    const row = skill.split("\n").find((line) => line.startsWith(`| \`${type}\` |`))
    assert.ok(row, `a table row for ${type}`)
    for (const key of NODE_KEYS[type]) assert.match(skill, new RegExp(`[\`\\s,(]${key}[\`\\s,:)]`), `${type}: ${key}`)
  }
})

test("every YAML example of the authoring skill validates, and its test passes", (t) => {
  const blocks = [...skill.matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!)
  const p = project(t)
  for (const block of blocks) {
    const path = /^# (\.flows\/\S+\.yaml)\n/.exec(block)?.[1]
    assert.ok(path, `each example starts with "# .flows/<file>":\n${block}`)
    p.write(path, block)
  }
  const used = new Set(blocks.flatMap((block) => [...block.matchAll(/\btype: (\w+)/g)].map((match) => match[1])))
  assert.deepEqual(NODE_TYPES.filter((type) => !used.has(type)), [], "an example of each node type")
  const valid = p.cli("validate")
  assert.equal(valid.code, 0, valid.out + valid.err)
  assert.doesNotMatch(valid.out + valid.err, /warning|error/)
  const tested = p.cli("test", "request-answer")
  assert.equal(tested.code, 0, tested.out + tested.err)
})
