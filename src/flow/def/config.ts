import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseCalendar } from "../calendar/config.ts"
import { setCalendar } from "../calendar/work.ts"
import { isZone, setZone, zoneProblem } from "../time/zone.ts"
import { parseConnections, parseSecrets } from "../connect/config.ts"
import { register } from "../connect/mask.ts"
import { secretStates } from "../connect/secrets.ts"
import { knowledgeConfig, knowledgeFiles } from "../knowledge/config.ts"
import { parseQuiet } from "../ops/quiet.ts"
import type { FlowsConfig, Json, Problem, ProviderConfig } from "../types.ts"
import { parsePeople } from "../people/parse.ts"
import { parseRepositories } from "../trees/parse.ts"
import { converterConfig } from "../files/convert/programs.ts"
import { notifyTargets } from "./auto/notify.ts"
import { at, knownKeys, Problems, Reader, readYaml } from "./check.ts"
import { isObject } from "./expr-eval.ts"

const defaults = (): FlowsConfig => ({
  version: 1,
  max_runs: 4,
  max_executions: 4,
  providers: { opencode: { type: "opencode" } },
  families: [],
  runs: { keep_days: 30 },
  sandbox: { network: "allow", env_allow: [], deny_read: [], allow_read: [] },
  web: {},
})

const PROVIDER_KEYS = {
  opencode: ["type", "model", "agent", "url", "password_env", "bin"],
  command: ["type", "command", "model", "prompt", "result", "result_path", "session_path", "cost_path", "resume_args", "env", "sandbox"],
  mock: ["type", "model", "script", "items", "cost_usd"],
}

const present = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T

function provider(problems: Problems, path: string, value: Json): ProviderConfig | undefined {
  if (!isObject(value)) return void problems.error(path, "must be a map")
  const reader = new Reader(problems, path, value)
  const type = reader.oneOf("type", ["opencode", "command", "mock"] as const)
  if (!type) {
    if (reader.get("type") === undefined) problems.error(at(path, "type"), "is required")
    return undefined
  }
  knownKeys(problems, path, value, PROVIDER_KEYS[type])
  const model = reader.string("model")
  if (type === "opencode") {
    return present({ type, model, agent: reader.string("agent"), url: reader.string("url"), password_env: reader.string("password_env"), bin: reader.string("bin") })
  }
  if (type === "mock") return present({ type, model, script: reader.string("script"), items: reader.int("items", 0), cost_usd: amount(reader, "cost_usd") })
  const command = reader.strings("command")
  if (!command?.length) return void problems.error(at(path, "command"), "a command provider needs a non-empty list of strings")
  return present({
    type, command, model,
    prompt: reader.oneOf("prompt", ["stdin", "arg"] as const) ?? "stdin",
    result: reader.oneOf("result", ["text", "json"] as const) ?? "text",
    result_path: reader.string("result_path"),
    session_path: reader.string("session_path"),
    cost_path: reader.string("cost_path"),
    resume_args: reader.strings("resume_args"),
    env: reader.env("env"),
    sandbox: reader.boolean("sandbox") ?? true,
  })
}

/** A sum of money: any number above zero. */
export function amount(reader: Reader, key: string): number | undefined {
  const value = reader.get(key)
  if (value === undefined || (typeof value === "number" && value > 0)) return value
  reader.problems.error(at(reader.path, key), "must be a number above zero")
}

function build(problems: Problems, raw: Record<string, Json>): FlowsConfig {
  const config = defaults()
  knownKeys(problems, "", raw, ["version", "max_runs", "max_executions", "default_provider", "providers", "families", "independence", "worktrees_dir", "base_branch", "repositories", "people", "runs", "sandbox", "web", "models", "limits", "notify", "quiet", "keep_awake", "secrets", "connections", "knowledge", "converters", "calendar", "timezone"])
  const top = new Reader(problems, "", raw)
  if (top.get("version") !== undefined && top.get("version") !== 1) problems.error("version", "must be 1")
  config.max_runs = top.int("max_runs", 1) ?? config.max_runs
  config.max_executions = top.int("max_executions", 1) ?? config.max_executions
  const worktrees = top.string("worktrees_dir")
  if (worktrees !== undefined) config.worktrees_dir = worktrees
  const branch = top.string("base_branch")
  if (branch !== undefined) config.base_branch = branch

  const repositories = parseRepositories(problems, top.get("repositories"))
  if (repositories) config.repositories = repositories
  const people = parsePeople(problems, top.get("people"))
  if (people) config.people = people

  const providers = Object.entries(top.object("providers") ?? {})
  if (providers.length) {
    config.providers = Object.fromEntries(providers.flatMap(([name, value]) => {
      const parsed = provider(problems, `providers.${name}`, value)
      return parsed ? [[name, parsed]] : []
    }))
  }
  const fallback = top.string("default_provider")
  if (fallback !== undefined) {
    if (Object.hasOwn(config.providers, fallback)) config.default_provider = fallback
    else problems.error("default_provider", `unknown provider "${fallback}"`)
  }

  const families = top.get("families")
  if (families !== undefined && !Array.isArray(families)) problems.error("families", "must be a list")
  if (Array.isArray(families)) {
    families.forEach((item, i) => {
      const path = `families.${i}`
      if (isObject(item) && typeof item.contains === "string" && item.contains && typeof item.family === "string" && item.family) {
        knownKeys(problems, path, item, ["contains", "family"])
        config.families.push({ contains: item.contains, family: item.family })
      } else problems.error(path, "needs the strings `contains` and `family`")
    })
  }

  const independence = top.oneOf("independence", ["maker", "model"] as const)
  if (independence) config.independence = independence

  const section = (name: string, keys: string[]): Reader => {
    const value = top.object(name) ?? {}
    knownKeys(problems, name, value, keys)
    return new Reader(problems, name, value)
  }
  const runs = section("runs", ["keep_days", "keep"])
  const keep = runs.string("keep")
  const days = keep === undefined ? undefined : /^(\d{1,5})d$/.exec(keep.trim())
  if (days === null) runs.problems.error("runs.keep", 'must be a number of days such as "90d"')
  else if (days && runs.get("keep_days") !== undefined) runs.problems.error("runs.keep", "say `keep` or `keep_days`, not both")
  config.runs.keep_days = days ? Number(days[1]) : runs.int("keep_days", 0) ?? config.runs.keep_days
  const sandbox = section("sandbox", ["network", "env_allow", "deny_read", "allow_read"])
  config.sandbox.network = sandbox.oneOf("network", ["allow", "deny"] as const) ?? "allow"
  for (const key of ["env_allow", "deny_read", "allow_read"] as const) config.sandbox[key] = sandbox.strings(key) ?? []
  const models = Object.entries(top.object("models") ?? {})
  if (models.length) {
    config.models = Object.fromEntries(models.flatMap(([name, value]) => {
      const list = typeof value === "string" ? [value] : value
      if (Array.isArray(list) && list.length && list.every((m) => typeof m === "string" && m)) return [[name, list as string[]]]
      problems.error(`models.${name}`, "needs a model, or a non-empty list of models")
      return []
    }))
  }
  if (top.get("limits") !== undefined) {
    const limits = section("limits", ["run_cost_usd", "run_tokens", "chain_cost_usd", "day_cost_usd", "day_cost_by_provider", "unpriced", "on_over", "warn_at"])
    const caps = limits.object("day_cost_by_provider")
    const byProvider = caps && Object.fromEntries(Object.keys(caps).flatMap((id) => {
      const cap = amount(new Reader(problems, "limits.day_cost_by_provider", caps), id)
      return cap === undefined ? [] : [[id, cap]]
    }))
    const warnAt = limits.get("warn_at")
    const part = typeof warnAt === "number" && warnAt >= 0 && warnAt <= 1 ? warnAt : undefined
    if (warnAt !== undefined && part === undefined) problems.error("limits.warn_at", "must be a part of a cap from 0 to 1, such as 0.8; 0 turns the warning off")
    config.limits = present({
      run_cost_usd: amount(limits, "run_cost_usd"), run_tokens: limits.int("run_tokens", 1), chain_cost_usd: amount(limits, "chain_cost_usd"), day_cost_usd: amount(limits, "day_cost_usd"),
      day_cost_by_provider: byProvider, unpriced: limits.oneOf("unpriced", ["ask", "allow"] as const),
      on_over: limits.oneOf("on_over", ["stop", "finish"] as const), warn_at: part,
    })
  }
  const port = section("web", ["port"]).int("port", 0)
  if (port !== undefined) config.web.port = port
  const secrets = parseSecrets(problems, top.get("secrets"))
  if (secrets) config.secrets = secrets
  const connections = parseConnections(problems, top.get("connections"), secrets)
  if (connections) config.connections = connections
  const knowledge = knowledgeConfig(problems, top.get("knowledge"))
  if (knowledge) config.knowledge = knowledge
  const converters = converterConfig(problems, top.object("converters"))
  if (converters) config.converters = converters
  const notify = notifyTargets(problems, top.get("notify"))
  if (notify) config.notify = notify
  const calendar = parseCalendar(problems, top.get("calendar"))
  if (calendar) config.calendar = calendar
  const timezone = top.string("timezone")
  if (timezone !== undefined) {
    if (isZone(timezone)) config.timezone = timezone
    else problems.error("timezone", zoneProblem(timezone))
  }
  const quiet = top.string("quiet")
  if (quiet !== undefined) {
    if (parseQuiet(quiet)) config.quiet = quiet
    else problems.error("quiet", 'must be two different times of day, such as "22:00-07:00"')
  }
  if (top.boolean("keep_awake")) config.keep_awake = true
  return config
}

function readInto(problems: Problems, source: string): FlowsConfig {
  const raw = readYaml(problems, source)
  const config = raw ? build(problems, raw) : defaults()
  problems.place()
  return config
}

/** The checks of reading the file, on text that is not written yet. */
export function checkConfig(source: string): { config: FlowsConfig; problems: Problem[] } {
  const problems = new Problems()
  return { config: readInto(problems, source), problems: problems.list }
}

export function loadConfig(root: string): { config: FlowsConfig; problems: Problem[] } {
  const problems = new Problems()
  let source = ""
  try {
    source = readFileSync(join(root, ".flows", "config.yaml"), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") problems.error("", `cannot read .flows/config.yaml: ${(error as Error).message}`)
  }
  const config = readInto(problems, source)
  setCalendar(config.calendar)
  // A file that cannot be read for a moment must not move running schedules to the machine's zone.
  if (!problems.failed) setZone(config.timezone)
  // Every process reads the config first, so every value is masked before anything can print it.
  secretStates(root, config)
  const kept = knowledgeFiles(root, config.knowledge ?? {})
  if (Object.keys(kept.sources).length) config.knowledge = { ...kept.sources, ...config.knowledge }
  for (const target of config.notify ?? []) if ("secret_env" in target && target.secret_env) register(process.env[target.secret_env] ?? "")
  return { config, problems: [...problems.list, ...kept.problems] }
}

/** A command that is not told which session to go on with would start a new one. */
export function resumes(config: FlowsConfig, provider: string): boolean {
  const settings = config.providers[provider]
  return settings?.type !== "command" || [...settings.command, ...(settings.resume_args ?? [])].some((arg) => arg.includes("{session}"))
}
