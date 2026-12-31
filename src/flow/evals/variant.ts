// The throwaway project of one model and prompt: the flow rewritten there, never in the project.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { isMap, isSeq, parseDocument } from "yaml"
import { loadConfig, loadFlows } from "../def/index.ts"
import { skillFile } from "../run/exec/agent.ts"
import { scratches } from "../testing/scratch.ts"
import { startSpace, type Start } from "./commit/tree.ts"
import type { AgentNode, FlowDef, FlowsConfig } from "../types.ts"
import { hashOf, type EvalFile } from "./file.ts"

export type Variant = {
  /** `provider/model` to ask; without it each node asks its own. */
  model?: string
  /** A file under .flows/prompts/ for the evaluated node; without it its own. */
  prompt?: string
}

export const agentNodes = (def: FlowDef, node?: string): AgentNode[] =>
  def.nodes.filter((n): n is AgentNode => n.type === "agent" && (node === undefined || n.id === node))

/** opencode and the mock read these from the project they serve. */
function copySetup(project: string, root: string, config: FlowsConfig) {
  const scripts = Object.values(config.providers).flatMap((p) => (p.type === "mock" && p.script ? [p.script] : []))
  for (const name of ["opencode.json", "opencode.jsonc", ".opencode", ...scripts]) {
    const from = resolve(project, name)
    if (relative(project, from).startsWith("..") || !existsSync(from) || existsSync(join(root, name))) continue
    mkdirSync(dirname(join(root, name)), { recursive: true })
    cpSync(from, join(root, name), { recursive: true, filter: (source) => basename(source) !== "node_modules" })
  }
}

function rewrite(root: string, file: EvalFile, def: FlowDef, path: string, variant: Variant) {
  const document = parseDocument(readFileSync(path, "utf8"))
  // `nodes:` is a map by id or a list of nodes that name themselves.
  const nodes = document.get("nodes")
  const place = (id: string) => (isSeq(nodes) ? nodes.items.findIndex((item) => isMap(item) && item.get("id") === id) : id)
  for (const node of agentNodes(def)) {
    const at = (key: string) => ["nodes", place(node.id), key]
    // Who may judge whose work is a rule for real runs; here it would only stop a model from being tried.
    document.deleteIn(at("independent_of"))
    // One attempt is judged: several proposals cost more, and `pick: person` would wait for someone.
    document.deleteIn(at("proposals"))
    // An evaluation never writes outside: the tools that write are refused.
    if (node.connections) document.setIn(at("connections"), document.createNode(node.connections.map((grant) => ({ ...grant, write: "refuse" }))))
    if (file.node !== undefined && node.id !== file.node) continue
    if (variant.model !== undefined) {
      document.setIn(at("model"), variant.model)
      document.setIn(at("fallback_models"), document.createNode([]))
    }
    if (variant.prompt !== undefined) {
      document.deleteIn(at("prompt"))
      document.setIn(at("prompt_file"), variant.prompt)
    }
  }
  writeFileSync(path, String(document))
}

/** A day cap would pause the throwaway engine; the evaluation holds the caps of the project itself. */
function dropCaps(root: string) {
  rmSync(join(root, ".flows", "domains"), { recursive: true, force: true })
  const dir = join(root, ".flows", "flows")
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".yaml"))) {
    const document = parseDocument(readFileSync(join(dir, name), "utf8"))
    if (!document.hasIn(["budget", "day_cost_usd"])) continue
    document.deleteIn(["budget", "day_cost_usd"])
    writeFileSync(join(dir, name), String(document))
  }
}

function load(root: string, flow: string) {
  const loaded = loadFlows(root, loadConfig(root).config).find((f) => f.name === flow)
  const errors = loaded?.problems.filter((p) => p.severity === "error") ?? []
  if (!loaded?.def || errors.length) throw new Error(errors.map((p) => `${p.path}: ${p.message}`).join("; ") || `the flow "${flow}" does not load`)
  return { def: loaded.def, path: join(root, loaded.file) }
}

/** Scratch projects for one evaluation: shared when nothing has to stay apart. */
export function workspace(project: string, config: FlowsConfig, file: EvalFile, def: FlowDef) {
  const pool = scratches(project, config.base_branch ?? "main")
  const nodes = agentNodes(def, file.node)
  // Without the files of the project an agent that reads them, or searches them, would judge an empty folder.
  const whole = file.project || nodes.some((n) => n.knowledge || n.access || n.isolation === "worktree" || n.worktree_of !== undefined)
  const git = nodes.some((n) => n.access || n.isolation === "worktree" || n.worktree_of !== undefined)

  const open = (variant: Variant, all: boolean, repo: boolean, start?: Start) => {
    const space = start ? startSpace(project, config.base_branch ?? "main", start) : pool.open(all || whole, repo || git || whole)
    const original = load(space.root, file.flow)
    const source = readFileSync(original.path, "utf8")
    const remove = () => {
      writeFileSync(original.path, source)
      space.remove()
    }
    try {
      copySetup(project, space.root, config)
      dropCaps(space.root)
      const clean = readFileSync(original.path, "utf8")
      rewrite(space.root, file, original.def, original.path, variant)
      const made = load(space.root, file.flow).def
      return { root: space.root, def: made, remove: () => { writeFileSync(original.path, clean); space.remove() } }
    } catch (e) {
      remove()
      throw e
    }
  }
  return {
    open,
    /** Hashes of what a result depends on, as the variant loads. */
    hashes(variant: Variant) {
      const space = open(variant, false, false)
      try {
        const asked = agentNodes(space.def, file.node)
        const prompt = hashOf(asked.map((n) => [n.prompt, n.system, n.skills.map((s) => skillFile(space.root, s))]))
        const varied = new Set(asked.map((n) => n.id))
        const flow = hashOf({
          ...space.def,
          nodes: space.def.nodes.map((n) => (varied.has(n.id) && n.type === "agent" ? { ...n, model: undefined, fallback_models: undefined, prompt: undefined } : n)),
        })
        return { prompt, flow }
      } finally {
        space.remove()
      }
    },
    close: () => pool.close(),
  }
}
export type Workspace = ReturnType<typeof workspace>
