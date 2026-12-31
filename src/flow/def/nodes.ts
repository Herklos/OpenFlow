import { checkRecordSpecs } from "../records/inputs.ts"
import { CHAT_KEYS, parseChat } from "../talk/parse.ts"
import { parseGrants } from "../gateway/spec.ts"
import { HTTP_KEYS, parseConnectNode, TOOL_KEYS, withSecrets } from "../connect/nodes.ts"
import { globProblem } from "../run/artifacts/glob.ts"
import { parseRecordNode, RECORD_KEYS } from "../records/node.ts"
import { parseAttach, parseShow, parseUncertain } from "../attach/parse.ts"
import { FILE_KEYS, parseFileNode } from "../files/parse.ts"
import { knowledgeUses, parseSearchNode, SEARCH_KEYS } from "../knowledge/node.ts"
import type { FlowNode, FlowsConfig, Json, NodeBase } from "../types.ts"
import { saved, timing, waiting } from "./auto/timing.ts"
import { resumes, amount } from "./config.ts"
import { at, didYouMean, duration, knownKeys, readFlowFile, Reader, resolveFlowFile } from "./check.ts"
import { isObject } from "./expr-eval.ts"
import { checkExpression, checkTemplate, type RefContext } from "./refs.ts"
import { parseAccess } from "../run/exec/access.ts"
import { parseProposals } from "../run/proposals/parse.ts"
import { parseTree, TREE_KEYS } from "../trees/parse.ts"
import { waitingFor } from "../waits/parse.ts"
import { humanOptions, inputSpecs, outputSchema, retry, validId } from "./spec.ts"
import { checkPeople } from "../people/parse.ts"

export type NodeContext = RefContext & { root: string; config: FlowsConfig }

export const NODE_TYPES = ["agent", "script", "human", "flow", "set", "wait", "http", "tool", "record", "file", "search", "chat"] as const
type NodeType = (typeof NODE_TYPES)[number]

const BASE = ["id", "type", "title", "description", "join", "retry", "timeout", "timeout_ms", "on_interrupt", "for_each", "ui"]
/** Keys of the nodes that run something: agent and script. */
const WORK = ["artifacts", "idle_timeout", "idle_timeout_ms"]
export const NODE_KEYS: Record<NodeType, string[]> = {
  agent: [...BASE, ...WORK, "finish_after", "finish_after_ms", "provider", "model", "effort", "fallback_models", "agent", "system", "system_file", "prompt", "prompt_file", "skills", "knowledge", "output", ...TREE_KEYS, "access", "independent_of", "session", "env", "options", "connections", "max_tool_calls", "role", "proposals", "attach", "max_cost_usd"],
  script: [...BASE, ...WORK, "run", "file", "args", "shell", "cwd", ...TREE_KEYS, "env", "stdin", "output_as", "output", "ok_codes", "sandbox"],
  human: [...BASE, "prompt", "prompt_file", "options", "fields", "show", "uncertain", "assignee", "except", "due", "remind", "on_due", "phone"],
  flow: [...BASE, "flow", "inputs"],
  set: [...BASE, "values", "save"],
  wait: [...BASE, "duration", "duration_ms", "until", "for", "up_to"],
  record: [...BASE, ...RECORD_KEYS],
  file: [...BASE, ...FILE_KEYS],
  search: [...BASE, ...SEARCH_KEYS],
  http: [...BASE, ...HTTP_KEYS],
  tool: [...BASE, ...TOOL_KEYS],
  chat: [...BASE.filter((key) => key !== "on_interrupt"), ...CHAT_KEYS],
}

/** Keys that replace each other: a default for one must not collide with the node's own other. */
const RIVALS = [["prompt", "prompt_file"], ["system", "system_file"], ["run", "file"], ["timeout", "timeout_ms"], ["duration", "duration_ms", "until", "for"], ["idle_timeout", "idle_timeout_ms"], ["finish_after", "finish_after_ms"], ["isolation", "worktree_of"], ["worktree", "worktree_of"]]

export function withDefaults(node: Record<string, Json>, defaults: Record<string, Json>): Record<string, Json> {
  const type = node.type
  const own = typeof type === "string" && Object.hasOwn(defaults, type) ? defaults[type] : undefined
  if (!isObject(own)) return node
  const fill = Object.entries(own).filter(([key]) => !Object.hasOwn(node, key) && !RIVALS.some((pair) => pair.includes(key) && pair.some((other) => Object.hasOwn(node, other))))
  return { ...Object.fromEntries(fill), ...node }
}

/** The inline text of `key`, or the content of the file named by `<key>_file`. */
export function inline(ctx: NodeContext, reader: Reader, key: "prompt" | "system"): string | undefined {
  const text = reader.string(key)
  const file = reader.string(`${key}_file`)
  if (file === undefined) return text
  const path = at(reader.path, `${key}_file`)
  if (text !== undefined) ctx.problems.error(path, `give "${key}" or "${key}_file", not both`)
  const read = readFlowFile(ctx.root, "prompts", file)
  if ("text" in read) return read.text
  ctx.problems.error(path, read.error)
  return ""
}

export function providerName(ctx: NodeContext, reader: Reader): string {
  const { config } = ctx
  const names = Object.keys(config.providers)
  const provider = reader.string("provider") ?? config.default_provider ?? (names.length === 1 ? names[0] : undefined)
  if (provider === undefined) ctx.problems.error(at(reader.path, "provider"), "is required: there are several providers and no default_provider")
  else if (!Object.hasOwn(config.providers, provider)) ctx.problems.error(at(reader.path, "provider"), `unknown provider "${provider}"`)
  return provider ?? ""
}

export function skillNames(ctx: NodeContext, reader: Reader): string[] {
  const skills = reader.strings("skills") ?? []
  for (const skill of skills) {
    if (!validId(skill) || "error" in resolveFlowFile(ctx.root, "skills", `${skill}/SKILL.md`)) ctx.problems.error(at(reader.path, "skills"), `unknown skill "${skill}"`)
  }
  return skills
}

const set = <T extends object>(target: T, values: Record<string, unknown>): T => {
  for (const [key, value] of Object.entries(values)) if (value !== undefined) (target as Record<string, unknown>)[key] = value
  return target
}

/** `independent_of: build`, a list, or `{ nodes: build, at_least: model }`. */
function independentOf(reader: Reader): { independent_of: string[]; independent_at_least?: "maker" | "model" } {
  const raw = reader.get("independent_of")
  if (!isObject(raw)) return { independent_of: typeof raw === "string" ? [raw] : reader.strings("independent_of") ?? [] }
  const path = at(reader.path, "independent_of")
  knownKeys(reader.problems, path, raw, ["nodes", "at_least"])
  const inner = new Reader(reader.problems, path, raw)
  const nodes = typeof inner.get("nodes") === "string" ? [inner.string("nodes")!] : inner.strings("nodes") ?? []
  if (!nodes.length && (inner.get("nodes") === undefined || Array.isArray(inner.get("nodes")))) reader.problems.error(at(path, "nodes"), "names the steps whose work is reviewed")
  const level = inner.oneOf("at_least", ["maker", "model"] as const)
  return { independent_of: nodes, ...(level ? { independent_at_least: level } : {}) }
}

function artifactGlobs(ctx: NodeContext, path: string, globs: string[] | undefined): string[] | undefined {
  globs?.forEach((glob, i) => {
    const problem = globProblem(glob)
    if (problem) ctx.problems.error(at(path, i), problem)
  })
  return globs
}

function finishAfter(ctx: NodeContext, reader: Reader, provider: string, timeout: number | undefined): number | undefined {
  const ms = duration(reader, "finish_after")
  if (ms === undefined) return
  const path = at(reader.path, reader.get("finish_after") === undefined ? "finish_after_ms" : "finish_after")
  if (timeout !== undefined && ms >= timeout) ctx.problems.error(path, "must be shorter than `timeout`")
  else if (Object.hasOwn(ctx.config.providers, provider) && !resumes(ctx.config, provider)) ctx.problems.warn(path, `does nothing here: provider "${provider}" cannot continue a session (its command has no {session})`)
  return ms
}

export function parseNode(ctx: NodeContext, id: string, raw: Record<string, Json>): FlowNode | undefined {
  const { problems, config } = ctx
  const path = `nodes.${id}`
  const reader = new Reader(problems, path, raw)
  const type = reader.oneOf("type", NODE_TYPES)
  if (!type) {
    if (reader.get("type") === undefined) problems.error(at(path, "type"), "is required")
    return undefined
  }
  knownKeys(problems, path, raw, NODE_KEYS[type])

  const base: NodeBase = {
    id,
    join: reader.oneOf("join", ["all", "any"] as const) ?? "all",
    retry: retry(reader),
    on_interrupt: reader.oneOf("on_interrupt", ["rerun", "ask", "fail"] as const) ?? (type === "script" ? "ask" : "rerun"),
  }
  set(base, { title: reader.string("title"), description: reader.string("description"), timeout_ms: duration(reader, "timeout") })
  const item = reader.get("for_each") !== undefined
  if (item) {
    const spec = reader.get("for_each")!
    const where = at(path, "for_each")
    let items: string | undefined
    let parallel = 4
    const extra: { on_error?: "continue" | "stop"; allow_failed?: boolean; key?: string; needs?: string; when?: string; once?: string } = {}
    if (typeof spec === "string") items = spec
    else if (isObject(spec)) {
      knownKeys(problems, where, spec, ["items", "max_parallel", "on_error", "allow_failed", "key", "needs", "when", "once"])
      const inner = new Reader(problems, where, spec)
      items = inner.string("items")
      parallel = inner.int("max_parallel", 1) ?? 4
      const onError = inner.oneOf("on_error", ["continue", "stop"] as const)
      if (onError) extra.on_error = onError
      if (inner.boolean("allow_failed")) {
        if (onError === "stop") problems.error(at(where, "allow_failed"), "goes with `on_error: continue`: with `stop` the node fails at the first item that fails")
        extra.allow_failed = true
      }
      for (const key of ["key", "needs", "when", "once"] as const) {
        const text = inner.string(key)
        if (text === undefined) continue
        checkExpression(ctx, at(where, key), text, { item: true })
        extra[key] = text
      }
      if ((extra.key === undefined) !== (extra.needs === undefined)) problems.error(where, "`key` and `needs` go together")
    }
    if (items === undefined) problems.error(where, "needs an expression, or a map with `items`")
    else {
      checkExpression(ctx, at(where, "items"), items)
      base.for_each = { items, max_parallel: parallel, ...extra }
    }
  }
  const ui = reader.object("ui")
  if (ui) {
    if (typeof ui.x === "number" && typeof ui.y === "number") base.ui = { x: ui.x, y: ui.y }
    else problems.error(at(path, "ui"), "needs the numbers x and y")
  }

  const template = <T extends Json | undefined>(key: string, value: T, shell = false): T => {
    if (value !== undefined) checkTemplate(ctx, at(path, key), value, { item }, shell)
    return value
  }
  const schema = () => (reader.get("output") === undefined ? undefined : outputSchema(problems, at(path, "output"), reader.get("output")!))
  const required = (key: string, value: string | undefined): string => {
    if (value === undefined && reader.get(key) === undefined) problems.error(at(path, key), "is required")
    return value ?? ""
  }

  if (type === "agent" || type === "script") {
    set(base, { idle_timeout_ms: duration(reader, "idle_timeout"), artifacts: template("artifacts", artifactGlobs(ctx, at(path, "artifacts"), reader.strings("artifacts"))) })
  }

  if (type === "agent") {
    const provider = providerName(ctx, reader)
    const skills = skillNames(ctx, reader)
    const prompt = inline(ctx, reader, "prompt")
    if (prompt === undefined && reader.get("prompt") === undefined) problems.error(at(path, "prompt"), "needs prompt or prompt_file")
    const node: FlowNode = {
      ...base,
      type,
      provider,
      fallback_models: reader.strings("fallback_models") ?? [],
      prompt: template("prompt", prompt ?? ""),
      skills,
      ...parseTree(ctx, reader, item),
      ...independentOf(reader),
      session: reader.oneOf("session", ["new", "continue"] as const) ?? "new",
      env: template("env", reader.env("env")),
      options: reader.object("options") ?? {},
    }
    set(node, { role: reader.string("role"), ...parseAttach(ctx, at(path, "attach"), reader.get("attach"), provider, item) })
    set(node, {
      connections: parseGrants(ctx, at(path, "connections"), reader.get("connections"), provider),
      max_tool_calls: reader.int("max_tool_calls", 1),
      max_cost_usd: amount(reader, "max_cost_usd"),
      model: reader.string("model"),
      effort: reader.string("effort"),
      agent: reader.string("agent"),
      system: template("system", inline(ctx, reader, "system")),
      knowledge: knowledgeUses(ctx, at(path, "knowledge"), reader.get("knowledge"), item),
      output: schema(),
      worktree_of: reader.string("worktree_of"),
      access: parseAccess(ctx, reader, provider, item),
      finish_after_ms: finishAfter(ctx, reader, provider, base.timeout_ms),
    })
    return set(node, { proposals: parseProposals(ctx, reader, node, item) })
  }
  if (type === "script") {
    const command = reader.string("run")
    const file = reader.string("file")
    if ((reader.get("run") === undefined) === (reader.get("file") === undefined)) problems.error(at(path, "run"), "needs exactly one of `run` and `file`")
    if (file !== undefined) {
      const found = resolveFlowFile(ctx.root, "scripts", file)
      if ("error" in found) problems.error(at(path, "file"), found.error)
    }
    const codes = reader.get("ok_codes")
    const okCodes = Array.isArray(codes) && codes.length && codes.every((code) => Number.isInteger(code)) ? (codes as number[]) : undefined
    if (codes !== undefined && !okCodes) problems.error(at(path, "ok_codes"), "must be a non-empty list of whole numbers")
    const output = schema()
    const node: FlowNode = {
      ...base,
      type,
      args: template("args", reader.strings("args") ?? []),
      shell: reader.string("shell") ?? "sh",
      ...parseTree(ctx, reader, item),
      env: withSecrets(ctx, path, reader.env("env"), item),
      output_as: reader.oneOf("output_as", ["text", "json"] as const) ?? (output ? "json" : "text"),
      ok_codes: okCodes ?? [0],
      sandbox: reader.boolean("sandbox") ?? true,
    }
    return set(node, {
      run: template("run", command, true),
      file,
      cwd: template("cwd", reader.string("cwd")),
      stdin: template("stdin", reader.string("stdin")),
      output,
      worktree_of: reader.string("worktree_of"),
    })
  }
  if (type === "human") {
    const prompt = inline(ctx, reader, "prompt")
    if (prompt === undefined && reader.get("prompt") === undefined) problems.error(at(path, "prompt"), "is required")
    const asked = { options: humanOptions(reader), fields: inputSpecs(problems, at(path, "fields"), reader.object("fields") ?? {}, (where, value) => checkTemplate(ctx, where, value, { item })) }
    checkRecordSpecs(problems, at(path, "fields"), asked.fields, ctx.root, ctx.inputs)
    asked.options.forEach((option, i) => {
      if (option.when !== undefined) checkExpression(ctx, at(path, `options.${i}.when`), option.when, { item })
      for (const name of option.requires ?? []) {
        if (!Object.hasOwn(asked.fields, name)) problems.error(at(path, `options.${i}.requires`), `no field "${name}"${didYouMean(name, Object.keys(asked.fields))}: add it under \`fields\``)
      }
    })
    checkPeople(ctx, path, reader, asked.options)
    return { ...base, type, prompt: template("prompt", prompt ?? ""), ...asked, ...parseShow(ctx, at(path, "show"), reader.get("show"), item), ...parseUncertain(ctx, at(path, "uncertain"), reader.get("uncertain"), asked.fields, item), ...timing(ctx, reader, item, asked), ...(reader.boolean("phone") === false ? { phone: false as const } : {}) }
  }
  if (type === "flow") return { ...base, type, flow: required("flow", reader.string("flow")), inputs: template("inputs", reader.object("inputs") ?? {}) }
  if (type === "set") {
    if (reader.get("values") === undefined) problems.error(at(path, "values"), "is required")
    const values = template("values", reader.object("values") ?? {})
    return { ...base, type, values, ...saved(ctx, reader, values, item) }
  }
  if (type === "http" || type === "tool") return parseConnectNode(ctx, type, reader, base, item)
  if (type === "chat") return parseChat(ctx, reader, base, item)
  if (type === "record") return parseRecordNode(ctx, reader, base, item)
  if (type === "search") return parseSearchNode(ctx, reader, base, item)
  if (type === "file") return parseFileNode(ctx, reader, base, item, schema())
  if (reader.get("for") !== undefined) return { ...base, type, ...waitingFor(ctx, reader, item) }
  if (reader.get("up_to") !== undefined) problems.error(at(path, "up_to"), "goes with `for`: how long to wait for it at most")
  return { ...base, type, ...waiting(ctx, reader, item) }
}
