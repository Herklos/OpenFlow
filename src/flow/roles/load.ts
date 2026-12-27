// .flows/roles/<name>.md: settings in front matter, standing instructions as the body. A role may extend one other.
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { at, didYouMean, ID, knownKeys, Problems, readFlowFile, Reader, readYaml, resolveFlowFile } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { matches } from "../gateway/names.ts"
import type { FlowsConfig, Json, Problem } from "../types.ts"

export const ROLE_KEYS = ["title", "extends", "model", "fallback_models", "skills", "access", "connections", "isolation", "env"]
/** The keys a role hands to a node. */
const SETTINGS = ["model", "fallback_models", "skills", "access", "connections", "isolation", "env"] as const

/** A role with what it extends folded in. `settings` holds only what is sound: the problems say what was left out. */
export type Role = { name: string; title?: string; settings: Record<string, Json>; body: string; problems: Problem[] }

export const roleFile = (name: string) => `.flows/roles/${name}.md`

export function roleNames(root: string): string[] {
  try {
    return readdirSync(join(root, ".flows", "roles")).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3)).sort()
  } catch { return [] }
}

type Own = { front: Record<string, Json>; body: string }

function readOwn(root: string, name: string, problems: Problems): Own | undefined {
  const read = readFlowFile(root, "roles", `${name}.md`)
  if (!("text" in read)) return void problems.error("", read.error)
  const text = read.text.replace(/^\uFEFF/, "")
  const match = /^---[ \t]*\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match) {
    if (/^---[ \t]*\r?\n/.test(text)) return void problems.error("", 'the front matter has no closing "---" line')
    return { front: {}, body: text.trim() }
  }
  const front = match[1]?.trim() ? readYaml(problems, match[1]) : {}
  return front && { front, body: text.slice(match[0].length).trim() }
}

/** The role's own keys, unsound ones dropped. */
function sound(root: string, config: FlowsConfig, front: Record<string, Json>, problems: Problems): Record<string, Json> {
  knownKeys(problems, "", front, ROLE_KEYS)
  const reader = new Reader(problems, "", front)
  const out: Record<string, Json> = {}
  const model = reader.string("model")
  if (model !== undefined) out.model = model
  const fallbacks = reader.strings("fallback_models")
  if (fallbacks) out.fallback_models = fallbacks
  // A name with no "/" must be one of `models:`, unless a command or mock provider takes its own names.
  const opencode = Object.values(config.providers).some((p) => p.type === "opencode")
  for (const [key, name] of [...(model === undefined ? [] : [["model", model]]), ...(fallbacks ?? []).map((m) => ["fallback_models", m])] as [string, string][]) {
    if (opencode && !name.includes("/") && !Object.hasOwn(config.models ?? {}, name)) {
      problems.warn(key, `"${name}" is not a model name in config.yaml and not provider/model${didYouMean(name, Object.keys(config.models ?? {}))}: add it under \`models:\``)
    }
  }
  const skills = reader.strings("skills")
  if (skills) {
    out.skills = skills.filter((skill) => {
      const found = ID.test(skill) && !("error" in resolveFlowFile(root, "skills", `${skill}/SKILL.md`))
      if (!found) problems.error("skills", `unknown skill "${skill}": write .flows/skills/${skill}/SKILL.md`)
      return found
    })
  }
  for (const [key, options] of [["access", ["write", "read", "none"]], ["isolation", ["none", "worktree"]]] as const) {
    const value = reader.oneOf(key, options as readonly string[])
    if (value !== undefined) out[key] = value
  }
  const env = reader.env("env")
  if (front.env !== undefined) out.env = env
  if (front.connections !== undefined) out.connections = connections(config, front.connections, problems)
  return out
}

function connections(config: FlowsConfig, raw: Json, problems: Problems): Json[] {
  if (!Array.isArray(raw)) return (problems.error("connections", "must be a list, such as [notes, { name: helpdesk, write: ask }]"), [])
  const all = config.connections ?? {}
  return raw.filter((entry, i) => {
    const name = typeof entry === "string" ? entry : isObject(entry) ? entry.name : undefined
    if (typeof name !== "string") return (problems.error(at("connections", i), "must be a connection name or a map with `name`"), false)
    if (!Object.hasOwn(all, name)) return (problems.error(at("connections", i), `unknown connection "${name}"${didYouMean(name, Object.keys(all))}: declare it under \`connections:\` in .flows/config.yaml`), false)
    const tools = isObject(entry) && Array.isArray(entry.tools) ? entry.tools : []
    const connection = all[name]!
    const declared = connection.type === "http" ? (connection.tools ?? []).map((t) => t.name) : []
    for (const tool of tools) {
      if (typeof tool === "string" && declared.length && !declared.some((d) => matches(tool, d))) problems.error(at("connections", i), `"${name}" has no tool "${tool}"${didYouMean(tool, declared)}`)
    }
    return true
  })
}

export function loadRole(root: string, config: FlowsConfig, name: string, seen: string[] = []): Role {
  const problems = new Problems()
  const role: Role = { name, settings: {}, body: "", problems: problems.list }
  if (!ID.test(name)) {
    problems.error("", `invalid role name "${name}": use [a-z][a-z0-9_-]*`)
    return role
  }
  const own = readOwn(root, name, problems)
  if (!own) return role
  const reader = new Reader(problems, "", own.front)
  role.title = reader.string("title")
  const parent = reader.string("extends")
  const settings = sound(root, config, own.front, problems)
  let base: Role | undefined
  if (parent !== undefined) {
    const chain = [...seen, name]
    const known = roleNames(root)
    if (chain.includes(parent)) problems.error("extends", `the roles extend each other in a circle: ${[...chain, parent].join(" -> ")}. Remove one \`extends\``)
    else if (!known.includes(parent)) problems.error("extends", `unknown role "${parent}"${didYouMean(parent, known.filter((n) => n !== name))}`)
    else base = loadRole(root, config, parent, chain)
  }
  if (base) role.problems.push(...base.problems.map((p) => ({ ...p, message: p.message.startsWith("the roles extend") ? p.message : `${base!.name}: ${p.message}` })))
  role.title ??= base?.title
  role.settings = merge(base?.settings ?? {}, settings)
  role.body = [base?.body, own.body].filter(Boolean).join("\n\n")
  return role
}

/** `over` wins key by key, `env` name by name. A model of its own leaves the other's fallbacks behind. */
export function merge(under: Record<string, Json>, over: Record<string, Json>): Record<string, Json> {
  const out: Record<string, Json> = {}
  for (const key of SETTINGS) {
    if (key === "fallback_models" && Object.hasOwn(over, "model") && !Object.hasOwn(over, key)) continue
    const value = Object.hasOwn(over, key) ? over[key] : under[key]
    if (value !== undefined) out[key] = value
  }
  if (isObject(under.env) && isObject(over.env)) out.env = { ...under.env, ...over.env }
  return out
}

