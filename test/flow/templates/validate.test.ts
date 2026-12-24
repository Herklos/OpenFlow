import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { repo, TEMPLATES } from "./helpers.ts"

const names = readdirSync(join(TEMPLATES, "flows")).map((file) => file.replace(/\.yaml$/, "")).sort()

test("the config and every flow load with no error and no warning", () => {
  const project = repo()
  project.write(".flows/config.yaml", readFileSync(join(TEMPLATES, "config.yaml"), "utf8"))
  const { config, problems } = loadConfig(project.root)
  assert.deepEqual(problems, [])
  assert.equal(config.default_provider, "opencode")
  assert.deepEqual(Object.keys(config.providers), ["opencode", "mock"])
  const flows = loadFlows(project.root, config)
  assert.deepEqual(flows.map((flow) => flow.name), names)
  for (const flow of flows) assert.deepEqual(flow.problems, [], flow.name)
})

test("the commented command providers parse once uncommented", () => {
  const project = repo()
  const text = readFileSync(join(TEMPLATES, "config.yaml"), "utf8")
  const open = text.replace(/^  # (claude|codex|gemini):\n(?:  #   .*\n)+/gm, (block) => block.replace(/^  # /gm, "  "))
  project.write(".flows/config.yaml", open)
  const { config, problems } = loadConfig(project.root)
  assert.deepEqual(problems, [])
  assert.deepEqual(Object.keys(config.providers), ["opencode", "mock", "claude", "codex", "gemini"])
})

test("builder, planner and reviewer come from different families", () => {
  const project = repo()
  const { config } = loadConfig(project.root)
  const family = (name: string) => {
    const model = config.models?.[name]?.[0] ?? name
    return config.families.find((f) => model.includes(f.contains))?.family
  }
  for (const flow of loadFlows(project.root, config)) {
    for (const node of flow.def!.nodes) {
      if (node.type !== "agent") continue
      for (const other of node.independent_of) {
        const author = flow.def!.nodes.find((n) => n.id === other)!
        assert.ok(author.type === "agent" && family(node.model!) && family(author.model!))
        assert.notEqual(family(node.model!), family(author.model!), `${flow.name}.${node.id}`)
      }
    }
  }
})
