// The agent and chat steps of the starter flows and packs that keep every tool. A step that needs the list made longer says why here.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const templates = fileURLToPath(new URL("../../../templates", import.meta.url))

const COMPUTES = "computes over the whole file with code; access: read would need git and refuse the helper files it writes"
const FULL: Record<string, string> = {
  "flows/build-task build": "writes the change in the worktree of the run",
  "flows/spike investigate": "tries things in a worktree that is thrown away",
  "data/data-clean apply": "writes the cleaned copy",
  "data/data-clean profile": COMPUTES,
  "data/data-clean verify": COMPUTES,
  "data/data-quality check": COMPUTES,
  "data/data-question analyse": COMPUTES,
  "data/data-question recompute": COMPUTES,
  "flow-maker/flow-maker-write build": "writes the files of the flow in its own worktree",
}

type Node = { type: string; access?: unknown; role?: string }

function full(name: string, dir: string): string[] {
  const flows = join(dir, "flows")
  if (!existsSync(flows)) return []
  return readdirSync(flows).filter((file) => file.endsWith(".yaml")).flatMap((file) => {
    const flow = parse(readFileSync(join(flows, file), "utf8")) as { defaults?: Record<string, Node>; nodes: Record<string, Node> }
    return Object.entries(flow.nodes).filter(([, node]) => {
      if (node.type !== "agent" && node.type !== "chat") return false
      const role = node.role && parse(readFileSync(join(dir, "roles", `${node.role}.md`), "utf8").split("---")[1]!) as Node
      const access = node.access ?? (role ? role.access : undefined) ?? flow.defaults?.[node.type]?.access
      return access === undefined || access === "write"
    }).map(([id]) => `${name}/${file.slice(0, -5)} ${id}`)
  })
}

test("every agent step with full access is known, with its reason", () => {
  const packs = join(templates, "packs")
  const found = [full("flows", join(templates, "flows")), ...readdirSync(packs).map((pack) => full(pack, join(packs, pack)))].flat()
  assert.deepEqual(found.sort(), Object.keys(FULL).sort())
})
