// What a pack needs from the project, and what it will do on its own: said before anything is copied.
import { recordWords } from "../def/auto/words.ts"
import { cronWords } from "../host/cron-words.ts"
import { accessSync, constants, existsSync } from "node:fs"
import { delimiter, join } from "node:path"
import { parse as yaml } from "yaml"
import { isObject } from "../def/expr-eval.ts"
import { secretValue } from "../connect/secrets.ts"
import type { FlowsConfig, Json, RecordTrigger } from "../types.ts"
import type { Pack } from "./manifest.ts"

export type Need = { kind: "model" | "connection" | "secret" | "script"; name: string; ok: boolean; note: string }

function runnable(root: string, pack: Pack, name: string): boolean {
  if (pack.files.has(`scripts/${name}`) || existsSync(join(root, ".flows", "scripts", name))) return true
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir || ".", name), constants.X_OK)
      return true
    } catch { return false }
  })
}

export function needsOf(root: string, config: FlowsConfig, pack: Pack): Need[] {
  const { needs } = pack.manifest
  return [
    ...needs.models.map((name): Need => {
      const found = config.models && Object.hasOwn(config.models, name) ? config.models[name] : undefined
      return { kind: "model", name, ok: !!found, note: found ? found.join(", ") : `add "${name}: <provider/model>" under models: in .flows/config.yaml` }
    }),
    ...needs.connections.map((name): Need => {
      const ok = !!config.connections && Object.hasOwn(config.connections, name)
      return { kind: "connection", name, ok, note: ok ? "set" : `add connections.${name} to .flows/config.yaml` }
    }),
    ...needs.secrets.map((name): Need => {
      const env = config.secrets && Object.hasOwn(config.secrets, name) ? config.secrets[name]!.env : undefined
      const ok = !!secretValue(root, config, name)
      return { kind: "secret", name, ok, note: ok ? "set" : env ? `set the variable ${env}` : `add "${name}: { env: NAME }" under secrets: in .flows/config.yaml` }
    }),
    ...needs.scripts.map((name): Need => {
      const ok = runnable(root, pack, name)
      return { kind: "script", name, ok, note: ok ? "found" : `install it, or write .flows/scripts/${name}` }
    }),
  ]
}

/** The flows of a pack as written, the unreadable ones left out. */
function flowDocs(pack: Pack): [string, Record<string, Json>][] {
  return [...pack.files].flatMap(([path, data]): [string, Record<string, Json>][] => {
    const name = /^flows\/([^/]+)\.yaml$/.exec(path)?.[1]
    if (name === undefined) return []
    try {
      const doc = yaml(data.toString("utf8")) as Json
      return isObject(doc) ? [[name, doc]] : []
    } catch { return [] }
  })
}

function nodesOf(doc: Record<string, Json>): [string, Record<string, Json>][] {
  const nodes: [string, Json][] = Array.isArray(doc.nodes) ? doc.nodes.map((n) => [isObject(n) ? String(n.id) : "?", n]) : isObject(doc.nodes) ? Object.entries(doc.nodes) : []
  return nodes.flatMap(([id, node]): [string, Record<string, Json>][] => (isObject(node) ? [[id, node]] : []))
}

/** The fields that the flows of a pack write on records of a kind, each with the flows that do. */
export function writtenFields(pack: Pack, kind: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [flow, doc] of flowDocs(pack)) {
    const nodes = nodesOf(doc).flatMap(([, node]) => (node.type === "record" && node.kind === kind ? [node] : []))
    const names = nodes.flatMap(({ fields, add }) => [fields, add].flatMap((map) => (isObject(map) ? Object.keys(map) : [])))
    for (const name of new Set(names)) out.set(name, [...(out.get(name) ?? []), flow])
  }
  return out
}

function startWords(trigger: Record<string, Json>): string {
  if (typeof trigger.cron === "string") return cronWords(trigger.cron)
  if (trigger.type === "schedule") return `every ${String(trigger.every)}`
  if (trigger.type === "occurrence") return `${trigger.before ? `${String(trigger.before)} before ` : ""}each date of ${String(trigger.kind)}`
  if (trigger.type === "record") return recordWords(trigger as Pick<RecordTrigger, "kind" | "on" | "when">)
  if (trigger.type === "files") return `for each new file in ${[trigger.paths].flat().join(", ")}`
  if (trigger.type === "flow") return `after ${[trigger.flow ?? trigger.flows].flat().join(", ")}`
  if (trigger.type === "poll") return `for each new item of the connection "${String(trigger.connection)}", asked every ${String(trigger.every)}`
  return trigger.type === "git" ? "when the branch moves" : `on a ${String(trigger.type)} call`
}

/** What `openflow up` will start without being asked. */
export function triggersOf(pack: Pack): string[] {
  return flowDocs(pack).flatMap(([name, doc]) => (Array.isArray(doc.triggers) ? doc.triggers : []).flatMap((trigger) => {
    if (!isObject(trigger)) return []
    return [`${name} starts by itself under \`openflow up\`: ${startWords(trigger)}`]
  }))
}

/** Commands and outside calls of the pack's flows. A guess is not needed: it is all in the YAML. */
export function actionsOf(pack: Pack): string[] {
  const out: string[] = []
  for (const [name, doc] of flowDocs(pack)) {
    for (const [id, node] of nodesOf(doc)) {
      const defaults = isObject(doc.defaults) && isObject(doc.defaults.script) ? doc.defaults.script : {}
      if (node.type === "script") {
        const open = (node.sandbox ?? defaults.sandbox) === false
        out.push(`${name}.${id} runs ${String(node.run ?? node.file ?? "a command")}${open ? " WITHOUT the sandbox" : ""}`)
      } else if (node.type === "http" || node.type === "tool") out.push(`${name}.${id} calls ${String(node.connection ?? node.url ?? "")}`)
    }
  }
  for (const [path, data] of pack.files) {
    if (path.startsWith("tests/") && /run:\s*true/.test(data.toString("utf8"))) out.push(`${path}: openflow test runs some of its commands for real`)
    if (path.startsWith("evals/") && /run:\s*true/.test(data.toString("utf8"))) out.push(`${path}: openflow eval runs some of its commands for real`)
  }
  return [...out, ...rolesOf(pack)]
}

/** What a pack's roles hand to every agent that takes one. */
function rolesOf(pack: Pack): string[] {
  return [...pack.files].flatMap(([path, data]) => {
    const name = /^roles\/([^/]+)\.md$/.exec(path)?.[1]
    const front = name === undefined ? undefined : /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(data.toString("utf8"))?.[1]
    if (front === undefined) return []
    let doc: Json
    try { doc = yaml(front) as Json } catch { return [] }
    const grants = isObject(doc) && Array.isArray(doc.connections) ? doc.connections : []
    return grants.map((g) => `role ${name} lets its agents use the connection ${isObject(g) ? `${String(g.name)}${g.write === "allow" ? " and write to it without asking" : g.write === "ask" ? " and ask to write to it" : ""}` : String(g)}`)
  })
}

export const risksOf = (pack: Pack): string[] => [...triggersOf(pack), ...actionsOf(pack)]
