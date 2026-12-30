// What each flow touches, read from its file so a flow that does not load still shows what it is missing.
// Nothing is run and nothing is asked over the network: files and PATH only.
import { recordWords } from "../def/auto/words.ts"
import { loadKinds } from "../records/kinds.ts"
import { accessSync, constants, realpathSync, statSync } from "node:fs"
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path"
import { connectionList } from "../connect/status.ts"
import { Problems, readFlowFile, readYaml, resolveFlowFile } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { parseCron } from "../host/cron.ts"
import type { Json, LoadedFlow, Notify, RecordTrigger } from "../types.ts"
import type { ConnectorItem, ConnectorKind, ConnectorState } from "../web/contract.ts"
import { cut, type ScreenData } from "./data.ts"

type Found = { state: ConnectorState; note?: string }
type Add = (kind: ConnectorKind, name: string, found: Found, node?: string, models?: string[]) => void

const OK: Found = { state: "ok" }
const map = (value: Json | undefined): Record<string, Json> => (isObject(value) ? value : {})
const text = (value: Json | undefined): string | undefined => (typeof value === "string" ? value : undefined)
const texts = (value: Json | undefined): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v) => typeof v === "string") : [])

function onPath(root: string, command: string): Found {
  const candidates = command.includes("/")
    ? [resolve(root, command)]
    : (process.env.PATH ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, command))
  const there = candidates.some((path) => {
    try {
      accessSync(path, constants.X_OK)
      return statSync(path).isFile()
    } catch { return false }
  })
  return there ? OK : { state: "missing", note: command.includes("/") ? "no such program" : "not on PATH" }
}

function file(root: string, dir: string, name: string): Found {
  const found = resolveFlowFile(root, dir, name)
  if ("path" in found) return OK
  return { state: found.error.endsWith("does not exist") ? "missing" : "problem", note: cut(found.error) }
}

function skill(root: string, name: string): Found {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes("..")) return { state: "problem", note: "not a skill name" }
  let outside = false
  for (const dir of [".flows", ".opencode"]) {
    try {
      const real = realpathSync(join(root, dir, "skills", name, "SKILL.md"))
      const rel = relative(realpathSync(root), real)
      if (rel.startsWith(`..${sep}`) || isAbsolute(rel)) outside = true
      else if (statSync(real).isFile()) return OK
    } catch { continue }
  }
  return outside ? { state: "problem", note: "leads outside the project" } : { state: "missing", note: "no SKILL.md" }
}

function provider(data: ScreenData, add: Add, id: string, node: Record<string, Json>): void {
  const names = Object.keys(data.config.providers)
  const name = text(node.provider) ?? data.config.default_provider ?? (names.length === 1 ? names[0] : undefined)
  if (name === undefined) return add("provider", "(none)", { state: "missing", note: "no default_provider in the config" }, id)
  const config = Object.hasOwn(data.config.providers, name) ? data.config.providers[name]! : undefined
  if (!config) return add("provider", name, { state: "missing", note: "not in the config" }, id)
  const named = data.config.models ?? {}
  const asked = [text(node.model) ?? config.model, ...texts(node.fallback_models)].filter((m): m is string => m !== undefined)
  const models = asked.map((m) => (Object.hasOwn(named, m) ? `${m} = ${named[m]!.join(", ")}` : m))
  let found = OK
  if (config.type === "command") {
    found = onPath(data.root, config.command[0]!)
    add("command", config.command[0]!, found, id)
  } else if (config.type === "opencode" && !config.url) found = onPath(data.root, config.bin ?? "opencode")
  add("provider", name, found.state === "ok" ? found : { state: found.state, note: `${config.type === "command" ? "its command is" : "opencode is"} ${found.note}` }, id, models)
}

function nodesOf(raw: Record<string, Json>): [string, Record<string, Json>][] {
  const entries: [string, Json][] = Array.isArray(raw.nodes) ? raw.nodes.map((n, i) => [text(map(n).id) ?? String(i), n]) : Object.entries(map(raw.nodes))
  const defaults = map(raw.defaults)
  return entries.map(([id, node]) => [id, { ...map(defaults[text(map(node).type) ?? ""]), ...map(node) }])
}

function connection(data: ScreenData, name: string): Found {
  const item = connectionList(data.root, data.config).find((c) => c.name === name)
  if (!item) return { state: "missing", note: "not in the config" }
  if (item.missing.length) return { state: "missing", note: cut(item.missing.map((m) => `${m.env} is not set`).join(", ")) }
  return item.note ? { state: item.state === "failed" ? "problem" : "missing", note: cut(item.note) } : OK
}

function node(data: ScreenData, add: Add, id: string, value: Record<string, Json>): void {
  const type = text(value.type)
  if (type === "agent" || type === "chat") provider(data, add, id, value)
  for (const name of texts(value.skills)) add("skill", name, skill(data.root, name), id)
  for (const key of ["prompt_file", "system_file"]) {
    const name = text(value[key])
    if (name !== undefined) add("prompt", name, file(data.root, "prompts", name), id)
  }
  if (type === "script") {
    const name = text(value.file)
    if (name !== undefined) add("script", name, file(data.root, "scripts", name), id)
    for (const match of (text(value.run) ?? "").matchAll(/\.flows\/scripts\/([A-Za-z0-9_./-]+)/g)) add("script", match[1]!, file(data.root, "scripts", match[1]!), id)
  }
  const link = type === "http" || type === "tool" ? text(value.connection) : undefined
  if (link !== undefined) add("connection", link, connection(data, link), id)
  const sub = type === "flow" ? text(value.flow) : undefined
  if (sub !== undefined) add("subflow", sub, data.flows.some((f) => f.name === sub) ? OK : { state: "missing", note: "no such flow" }, id)
}

function trigger(data: ScreenData, add: Add, value: Record<string, Json>): void {
  if (value.type === "schedule") {
    const cron = text(value.cron)
    let found = OK
    if (cron !== undefined) try { parseCron(cron) } catch (e) { found = { state: "problem", note: cut((e as Error).message) } }
    add("trigger", cron !== undefined ? `cron ${cron}` : `every ${String(value.every ?? `${String(value.every_ms)}ms`)}`, found)
  } else if (value.type === "flow") {
    const from = [...texts(value.flows), ...texts(value.flow)]
    const missing = from.filter((name) => !data.flows.some((f) => f.name === name))
    add("trigger", `when ${from.join(", ")} ${String(value.on ?? "finished")}`, missing.length ? { state: "missing", note: `no flow ${missing.join(", ")}` } : OK)
  } else if (value.type === "git") {
    const paths = texts(value.paths)
    add("trigger", `git ${text(value.branch) ?? "(checked out branch)"}${paths.length ? ` ${paths.join(" ")}` : ""}`, onPath(data.root, "git"))
  } else if (value.type === "poll") {
    const name = text(value.connection) ?? ""
    const found = data.config.connections && Object.hasOwn(data.config.connections, name)
    add("trigger", `poll ${name} every ${String(value.every ?? `${String(value.every_ms)}ms`)}`, found ? OK : { state: "missing", note: `no connection "${name}"` })
  } else if (value.type === "occurrence") {
    const kind = text(value.kind) ?? ""
    add("trigger", `${text(value.before) ? `${text(value.before)} before ` : ""}each date of ${kind}`, loadKinds(data.root).some((k) => k.name === kind && k.def?.repeat) ? OK : { state: "missing", note: `no kind "${cut(kind)}" with repeat:` })
  } else if (value.type === "record") {
    const kind = text(value.kind) ?? ""
    add("trigger", recordWords({ kind, on: value.on as RecordTrigger["on"], when: text(value.when) }), loadKinds(data.root).some((k) => k.name === kind && k.def) ? OK : { state: "missing", note: `no kind "${cut(kind)}"` })
  } else if (value.type === "files") add("trigger", `files ${texts(value.paths).join(" ")}`, OK)
  else if (value.type === "webhook") {
    const secret = text(value.secret) ?? ""
    const known = !!data.config.secrets && Object.hasOwn(data.config.secrets, secret)
    add("trigger", "webhook", known ? OK : { state: "missing", note: `no secret "${cut(secret)}" in config.yaml` })
  }
  else add("trigger", String(value.type), { state: "problem", note: "unknown trigger type" })
}

/** Only the host of a URL is shown: the rest may hold a secret. */
function notify(data: ScreenData, add: Add, target: Notify): void {
  const on = `on ${target.on.join(", ")}`
  if ("command" in target) {
    const found = onPath(data.root, target.command[0]!)
    return add("notify", `${on}: ${target.command[0]}`, found)
  }
  let host = ""
  try { host = new URL(target.url).host } catch { /* reported below */ }
  add("notify", `${on}: ${host || "(unreadable url)"}`, host ? OK : { state: "problem", note: "the url cannot be read" })
}

function flowConnectors(data: ScreenData, flow: LoadedFlow) {
  const items = new Map<string, ConnectorItem>()
  const add: Add = (kind, name, found, id, models) => {
    const key = `${kind}\0${name}`
    const item = items.get(key) ?? items.set(key, { kind, name: cut(name), ...found, nodes: [] }).get(key)!
    if (id !== undefined && !item.nodes.includes(id)) item.nodes.push(id)
    for (const model of models ?? []) if (!item.models?.includes(model)) (item.models ??= []).push(cut(model))
  }
  const read = readFlowFile(data.root, "flows", `${flow.name}.yaml`)
  const raw = "text" in read ? readYaml(new Problems(), read.text) ?? {} : {}
  for (const [id, value] of nodesOf(raw)) node(data, add, id, value)
  for (const value of Array.isArray(raw.triggers) ? raw.triggers : []) trigger(data, add, map(value))
  for (const target of data.config.notify ?? []) if (!target.flows || target.flows.includes(flow.name)) notify(data, add, target)

  const list = [...items.values()]
  const error = flow.problems.find((p) => p.severity === "error")
  const bad = list.filter((item) => item.state !== "ok").length
  return {
    flow: flow.name, title: flow.def?.title,
    state: (error ? "problem" : list.some((item) => item.state === "missing") ? "missing" : bad ? "problem" : "ok") as ConnectorState,
    note: error ? cut(`${error.path ? `${error.path}: ` : ""}${error.message}`) : bad ? `${bad} of ${list.length} not ok` : undefined,
    items: list,
  }
}

export function connectors(data: ScreenData, scope: ReadonlySet<string>) {
  return { type: "connectors" as const, items: data.flows.filter((flow) => scope.has(flow.name)).map((flow) => flowConnectors(data, flow)) }
}
