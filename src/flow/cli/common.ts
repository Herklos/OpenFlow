// What every command shares: arguments, the project, output.
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { boardRoot, isLinkedWorktree } from "../../root.ts"
import { didYouMean } from "../def/check.ts"
import { loadConfig } from "../def/index.ts"
import { listRuns, readRun } from "../run/index.ts"
import { runIds } from "../run/read.ts"
import type { HumanRequest, FlowsConfig, LoadedFlow, Problem, RunState } from "../types.ts"

export type Context = { cwd: string; out: (line: string) => void; err: (line: string) => void }
export type Command = (context: Context, argv: string[]) => number | Promise<number>

export class CliError extends Error {}

/** One place for the usage lines: `--help` and argument errors print the same. */
export const USAGE = {
  init: "init [dir] [--force] [--template <name>] [--provider <opencode|claude|codex|gemini|mock>] [--models <claude|xai|openai|mistral|mixed>] [--pack <name>]... [--list]",
  add: "add <built-in name|folder|git address> [--yes] [--dry-run] [--replace path]...",
  packs: "packs [--json] | packs update [name] [--to tag|branch|commit] [--diff] [--yes] [--dry-run] | packs remove <name> [--dry-run]",
  new: "new <flow> [--from <flow>] | new --kind <name>",
  validate: "validate [name]",
  schema: "schema [--write]",
  list: "list [--json]",
  show: "show <flow> [--mermaid] [--json] | show <run> <node> [--index n] [--json]",
  run: "run <flow> [name=value]... [-i|--input k=v]... [--input-file f] [--title t] [--detach] [--dry [--answer node=value]...] [--json]",
  runs: "runs [--flow <name>] [--status <status>] [--limit n] [--json]",
  status: "status [run] [--json]",
  log: "log <run> <node> [--follow] [--prompt] [--output] [--visit n] [--index n]",
  needs: "needs [--mine] [--json] | needs --leave <flow|state file>",
  files: "files <run> [--copy dir] [--json]",
  kinds: "kinds [--json]",
  records: "records [kind] [--where expr] [--sort [-]field] [--limit n] [--json] | records check [kind] | records import <file.csv|json> --kind k [--map \"Column=field\"]... [--key field] [--dry-run] [--skip-invalid] | records export [kind] [--where expr] [--format csv|json] | records due-to-delete [--json] | records purge [--yes] | records forget <id> [--yes] [--cases] [--cancel] [--linked] | records duplicates [--ignore a b] [kind] [--json] | records merge <keep> <gone> [--yes] | records about <text> [--out file.json]",
  record: "record <id> [--json] | record new <kind> name=value... | record set <id> name=value... | record delete <id> | record note <id> text | record log <id> [--json]  [--status s] [--body text] [--body-file f] [--base hash]",
  search: "search <word>... [--json] | search --in <source> [--in ...] <word>... [--limit n] [--rebuild] [--json]",
  domains: "domains [--json]",
  domain: "domain <name> [--json]",
  board: "board [domain|flow] [figures screen] [--json]",
  test: "test [flow] [--case name] [--json] | test --init <flow>",
  roles: "roles [name] [--json]",
  stats: "stats [--days n] [--flow name] [--json]",
  eval: "eval [name] [--models a,b] [--prompts a.md,b.md] [--repeat n] [--max-cost dollars] [--dry-run] [--yes] [--json] | eval add <run> <node> [--eval name] [--omit name]... [--keep name]... | eval from-commit <commit> [--eval name] [--check command] | eval compare <name> | eval compare <result> <result>",
  decide: "decide <run> [node] <choice> [--note t] [--field k=v]... [--index n] [--all] [--detach]",
  talk: "talk <run> [node] [--index n]",
  say: "say <run> [node] <text> [--index n] [--detach]",
  cancel: "cancel <run> [--note t] [--detach]",
  pause: "pause <run> [--detach]",
  resume: "resume <run> [--detach]",
  retry: "retry <run> [node] [--all] [--yes] [--accept] [--detach]",
  verify: "verify [run] [--json]",
  providers: "providers [--all] [--json] | providers check [id] | providers resume <id>",
  models: "models [provider] [--json] | models pick [claude|xai|openai|mistral|mixed]",
  limits: "limits [--json] | limits set <dollars> | limits off, with [--domain d | --flow f | --provider p | --chain]",
  connections: "connections [--json] | connections test [name] | connections tools <name> [--json]",
  call: "call <connection> <tool> [name=value]... [--write]",
  poll: "poll <flow> [--json]",
  mcp: "mcp",
  doctor: "doctor [--json]",
  backup: "backup [file]",
  restore: "restore <file> [--force]",
  repair: "repair <run>",
  service: "service install [--yes] [--env-file f] | service status | service remove",
  digest: "digest [--days n] [--json]",
  rules: "rules [--json] | rules try | rules log [--days n] [--json]",
  up: "up [--port n] [--no-web] [--read-only]",
  web: "web [--port n] [--read-only]",
  calendar: "calendar [key|off]",
  people: "people [--json] | people key <id> [--remove]",
  phone: "phone [--json] | phone on | phone add | phone remove <name|id> | phone off",
}

export const QUEUED = "queued for the host (not applied yet): no host is running, start `openflow up` to apply it"

type Spec = Record<string, "string" | "boolean" | "list">

export function parse(argv: string[], spec: Spec, min: number, max: number, usage: string, short: Record<string, string> = {}) {
  const options = Object.fromEntries(Object.entries(spec).map(([name, kind]) => [name, { ...(kind === "list" ? { type: "string" as const, multiple: true } : { type: kind }), ...(short[name] ? { short: short[name] } : {}) }]))
  let parsed
  try { parsed = parseArgs({ args: argv, options, allowPositionals: true }) } catch (e) {
    // Node adds how to pass a positional that starts with a dash: advice for another case.
    throw new CliError(`${(e as Error).message.replace(/\. To specify a positional argument.*$/s, "")}\nusage: openflow ${usage}`)
  }
  if (parsed.positionals.length < min || parsed.positionals.length > max) throw new CliError(`usage: openflow ${usage}`)
  const values = parsed.values as Record<string, unknown>
  return {
    args: parsed.positionals,
    text: (name: string) => values[name] as string | undefined,
    flag: (name: string) => values[name] === true,
    list: (name: string) => (values[name] as string[] | undefined) ?? [],
  }
}

export function pairs(list: string[], flag: string): Record<string, string> {
  return Object.fromEntries(list.map((item) => {
    const at = item.indexOf("=")
    if (at < 1) throw new CliError(`${flag} takes key=value, got ${item}`)
    return [item.slice(0, at), item.slice(at + 1)]
  }))
}

export function whole(text: string | undefined, flag: string): number | undefined {
  if (text === undefined) return
  if (!/^\d+$/.test(text)) throw new CliError(`${flag} takes a number, got ${text}`)
  return Number(text)
}

/** The nearest directory with .flows/. A linked git worktree belongs to its main checkout. */
export function projectRoot(cwd: string): string {
  const rooted = boardRoot(cwd)
  for (let dir = rooted; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".flows"))) return dir
    if (dirname(dir) === dir) throw new CliError(`no .flows/ in ${resolve(cwd)} or above: run openflow init`)
  }
}

/** The linked git worktree around `cwd`, when it has a `.flows/` of its own. */
function ownWorktree(cwd: string): string | undefined {
  if (!isLinkedWorktree(cwd)) return
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".flows", "flows")) || existsSync(join(dir, ".flows", "config.yaml"))) return dir
    if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return
  }
}

/** For `validate` and `test`: a linked worktree with a `.flows/` of its own is checked as it is, not the main checkout. */
export function checkedRoot(context: Context): string {
  const own = ownWorktree(context.cwd)
  if (own) context.err(`checking the .flows/ of this worktree: ${own}`)
  return own ?? projectRoot(context.cwd)
}

/** For what runs flows: the main checkout, and in a worktree with flows of its own a word that these are not used. */
export function runningRoot(context: Context): string {
  const root = projectRoot(context.cwd)
  const own = ownWorktree(context.cwd)
  if (own) context.err(`running the flows of the main checkout, in its files: ${root}\nthis worktree has a .flows/ of its own, which only validate and test use: ${own}`)
  return root
}

export function projectConfig(root: string): FlowsConfig {
  const { config, problems } = loadConfig(root)
  const errors = problems.filter((p) => p.severity === "error")
  if (errors.length) throw new CliError(errors.map((p) => formatProblem(".flows/config.yaml", p)).join("\n"))
  return config
}

export const formatProblem = (file: string, p: Problem) =>
  `${p.file ?? file}${p.line === undefined ? "" : `:${p.line}:${p.column}`}: ${p.severity}: ${p.path ? `${p.path}: ` : ""}${p.message}`

export const formatNote = (file: string, p: Omit<Problem, "severity">) => `${file}${p.line === undefined ? "" : `:${p.line}:${p.column}`}: note: ${p.path}: ${p.message}`

export function pickFlow(flows: LoadedFlow[], name: string): LoadedFlow {
  const flow = flows.find((f) => f.name === name)
  if (!flow) throw new CliError(`no flow ${name}${didYouMean(name, flows.map((f) => f.name)) || ": openflow list shows them"}`)
  return flow
}

/** A full id, a unique start or end of one, or `last` (the newest top-level run). */
export function runId(root: string, ref: string): string {
  const ids = runIds(root)
  if (ids.includes(ref)) return ref
  if (ref === "last") {
    const last = listRuns(root).find((run) => !run.parent)
    if (last) return last.id
    throw new CliError("no runs yet")
  }
  const found = ref ? ids.filter((id) => id.startsWith(ref) || id.endsWith(ref)) : []
  if (found.length > 1) throw new CliError(`${ref} names ${found.length} runs: ${found.slice(-5).join(", ")}`)
  if (!found.length) throw new CliError(`no run ${ref}`)
  return found[0]!
}

export function findRun(root: string, ref: string): RunState {
  const run = readRun(root, runId(root, ref))
  if (!run) throw new CliError(`no run ${ref}`)
  return run
}

export function span(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `${minutes}m${Math.floor((ms % 60_000) / 1000)}s`
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h${minutes % 60}m` : `${Math.floor(minutes / 1440)}d${Math.floor(minutes / 60) % 24}h`
}

/** A schedule's interval as it would be written: `1d`, `1h30m`, without the parts that are zero. */
export function interval(ms: number): string {
  let rest = ms
  const parts = ([["d", 86_400_000], ["h", 3_600_000], ["m", 60_000], ["s", 1000], ["ms", 1]] as const).map(([unit, size]) => {
    const n = Math.floor(rest / size)
    rest -= n * size
    return n ? `${n}${unit}` : ""
  })
  return parts.join("") || "0s"
}

/** Text from agents, scripts and people goes to the terminal without control characters. */
export const clean = (text: string) => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "")

export const oneLine = (text: string, max = 200) => {
  const line = clean(text).replace(/\s+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 3)}...` : line
}

/** The first line of a question: what a list of them shows. */
export const headline = (text: string, max = 200) => oneLine(clean(text).trim().split("\n")[0]!, max)

/** A question in full, as lines indented under what names it. */
export function questionLines(prompt: string): string[] {
  const text = clean(prompt).trim()
  return (text.length > 4000 ? `${text.slice(0, 4000)}...` : text).split("\n").map((line) => `  ${line}`.trimEnd())
}

export function packageRoot(): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) return dir
    if (dirname(dir) === dir) throw new CliError("cannot find the openflow package")
  }
}

/** What a service starts. A release goes by the `current` link of the installer, which an update moves. */
export function commandPath(root = packageRoot()): string {
  const current = join(dirname(root), "current")
  return join(existsSync(current) && realpathSync(current) === realpathSync(root) ? current : root, "bin", "openflow")
}

declare const OPENFLOW_VERSION: string | undefined
export const version = (): string => typeof OPENFLOW_VERSION === "string"
  ? OPENFLOW_VERSION
  : (JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8")) as { version: string }).version

/** What the question proposes, so that an answer without the field is no surprise. */
export function filled({ request }: { request: HumanRequest }, name: string): string[] {
  const { default: value, type } = request.fields[name]!
  const proposed = value === undefined || value === null || value === "" || type === "table" ? [] : [`now: ${oneLine(typeof value === "string" ? value : JSON.stringify(value), 120)}`]
  return [...proposed, ...(request.uncertain?.includes(name) ? ["may have been read wrong"] : [])]
}
