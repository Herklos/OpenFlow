// What can be said about a sign-in and the models flows name.
import { asksModel, namedBy, type Talker } from "../talk/node.ts"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PROVIDER_ENV } from "../../credentials.ts"
import { didYouMean, locate } from "../def/check.ts"
import type { FlowsConfig, LoadedFlow, Problem } from "../types.ts"
import type { Catalog, ProviderOffer } from "./types.ts"

/** The exact next step when a sign-in is missing. */
export function nextStep(id: string, offer?: Pick<ProviderOffer, "env" | "login">): string {
  const env = offer?.env.length ? offer.env : [...(PROVIDER_ENV[id] ?? [])]
  const login = offer?.login === false ? "" : `opencode auth login ${id}`
  const set = env.length ? `set ${env[0]} in the environment of openflow` : ""
  return [login, set].filter(Boolean).join(", or ") || `add the provider ${id} to opencode.json`
}

/** The models a node may call with an opencode provider, names resolved, with the name that led to each. */
export function modelsOf(node: Talker, config: FlowsConfig): { model: string; via?: string }[] {
  const preset = node.model === undefined ? config.providers[node.provider]?.model : undefined
  const asked = [...(preset ? [preset] : []), ...namedBy(node)]
  return asked.flatMap((name) => (config.models && Object.hasOwn(config.models, name) ? config.models[name]!.map((model) => ({ model, via: name })) : [{ model: name }]))
}

const ALIASES = /^(sonnet|opus|haiku|fable)$/
const FIX = "openflow init --models claude|xai|openai|mistral|mixed writes names opencode takes"
const fixFor = (name: string) => (ALIASES.test(name) ? `"${name}" is a short name of claude, which opencode cannot take: openflow init --models claude writes the full names` : `"${name}" is not provider/model, which opencode needs: ${FIX}`)
const byDefaultOpencode = (config: FlowsConfig) => config.providers[config.default_provider ?? Object.keys(config.providers)[0]!]?.type === "opencode"

/** Names under `models:` that opencode, as the default provider, cannot take. No catalog is needed to tell. */
export function unusableModels(config: FlowsConfig): Problem[] {
  if (!byDefaultOpencode(config)) return []
  return Object.entries(config.models ?? {}).flatMap(([role, refs]): Problem[] =>
    refs.every((ref) => !ref.includes("/")) ? [{ path: `models.${role}`, message: fixFor(refs[0]!), severity: "warning" }] : [])
}

/**
 * A warning for each model opencode does not offer. Only providers whose models the catalog lists are judged:
 * the models of one that is not signed in are not known.
 */
export function modelWarnings(root: string, config: FlowsConfig, flow: LoadedFlow, catalog: Catalog | undefined, source?: string): Problem[] {
  const known = new Set(catalog?.models.map((m) => m.ref))
  const listed = new Set(catalog?.models.map((m) => m.provider))
  const out: Problem[] = []
  for (const node of flow.def?.nodes ?? []) {
    if (!asksModel(node) || config.providers[node.provider]?.type !== "opencode") continue
    for (const { model, via } of modelsOf(node, config)) {
      const at = model.indexOf("/")
      const provider = model.slice(0, at)
      if (known.has(model) || (at > 0 && !listed.has(provider))) continue
      // Without a catalog only what can never work is said: a short name of claude.
      if (!catalog && !ALIASES.test(model)) continue
      // A name of models: is said once, for the config.
      if (via && byDefaultOpencode(config) && config.models![via]!.every((ref) => !ref.includes("/"))) continue
      const same = (catalog?.models ?? []).filter((m) => at < 1 || m.provider === provider).map((m) => m.ref)
      const named = via ? ` (named by models.${via} in config.yaml)` : ""
      const message = ALIASES.test(model)
        ? `${fixFor(model)}${named}`
        : at < 1
        ? `"${model}" is not a model name in config.yaml and not provider/model${didYouMean(model, Object.keys(config.models ?? {}))}: ${FIX}`
        : `"${model}" is not offered by opencode${named}${didYouMean(model, same)}`
      const path = `nodes.${node.id}.model`
      let where = {}
      try { where = locate(source ?? readText(root, flow.file))(path) } catch { /* no position */ }
      if (!out.some((p) => p.message === message && p.path === path)) out.push({ path, message, severity: "warning", ...where })
    }
  }
  return out
}

const readText = (root: string, file: string) => readFileSync(join(root, file), "utf8")
