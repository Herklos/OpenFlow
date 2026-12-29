// `openflow init`: the plugin bundle and the templates, without ever overwriting an edited file.
import { createHash } from "node:crypto"
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { parse as yaml } from "yaml"
import { sandboxStatus } from "../../sandbox.ts"
import { applyPlan, planFiles } from "../../install.ts"
import { boardRoot, isLinkedWorktree } from "../../root.ts"
import { readLock } from "../packs/lock.ts"
import { planAdd } from "../packs/plan.ts"
import { builtinNames, fetchPack } from "../packs/source.ts"
import { catalogOf } from "../catalog/cache.ts"
import { CHOICES, oneMakerWords, pickModels, type Choice } from "../catalog/pick.ts"
import { editModels, hasModels, templateModels, withOneMaker } from "../catalog/write.ts"
import { loadConfig } from "../def/index.ts"
import { sandboxAdvice } from "../run/exec/script.ts"
import { install, packsDir } from "./packs/add.ts"
import { sayPick } from "./providers/models.ts"
import { showChanges, showPack } from "./packs/show.ts"
import { CliError, packageRoot, parse, USAGE, version, type Command, type Context } from "./common.ts"

export const PLUGIN_PATH = ".opencode/plugins/openflow.js"
export const INSTALL = ".flows/install.json"
const IGNORE = [".flows/runs/", ".flows/inbox/", ".flows/state/", ".flows/.lock", ".flows/secrets.env"]

const templatesDir = () => process.env.OPENFLOW_TEMPLATES || join(packageRoot(), "templates", "flows")

function templateFiles(dir: string): Map<string, Buffer> {
  if (!existsSync(dir)) throw new CliError(`no templates at ${dir}`)
  const out = new Map<string, Buffer>()
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const full = join(entry.parentPath, entry.name)
    out.set(full.slice(dir.length + 1), readFileSync(full))
  }
  return out
}

type Doc = Record<string, unknown>
const isMap = (v: unknown): v is Doc => !!v && typeof v === "object" && !Array.isArray(v)

/** The flow and every prompt, script, skill and subflow it names, plus the config. */
function closure(files: Map<string, Buffer>, name: string): Map<string, Buffer> {
  if (!files.has(`flows/${name}.yaml`)) throw new CliError(`no template ${name}: see openflow init --list`)
  const keep = new Set<string>()
  const add = (path: string) => {
    if (keep.has(path) || !files.has(path)) return
    keep.add(path)
    const text = files.get(path)!.toString("utf8")
    for (const match of text.matchAll(/(?:\.flows\/)?((?:scripts|prompts)\/[A-Za-z0-9_./-]+)/g)) add(match[1]!)
    if (path.startsWith("flows/")) walk(yaml(text))
  }
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk)
    if (!isMap(value)) return
    for (const [key, item] of Object.entries(value)) {
      if ((key === "prompt_file" || key === "system_file") && typeof item === "string") add(`prompts/${item}`)
      else if (key === "file" && typeof item === "string") add(`scripts/${item}`)
      else if (key === "flow" && typeof item === "string") add(`flows/${item}.yaml`)
      else if ((key === "role" || key === "extends") && typeof item === "string") {
        const path = `roles/${item}.md`
        add(path)
        const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(files.get(path)?.toString("utf8") ?? "")?.[1]
        if (front) walk(yaml(front))
      } else if (key === "skills" && Array.isArray(item)) {
        for (const skill of item) for (const path of files.keys()) if (path.startsWith(`skills/${skill}/`)) add(path)
      } else walk(item)
    }
  }
  add(".gitignore")
  add("config.yaml")
  add(`flows/${name}.yaml`)
  add(`tests/${name}.yaml`)
  // A domain comes along only when all of its flows did.
  for (const [path, data] of files) {
    if (!path.startsWith("domains/")) continue
    const flows = (yaml(data.toString("utf8")) as Doc | undefined)?.flows
    if (Array.isArray(flows) && flows.every((flow) => keep.has(`flows/${flow}.yaml`))) keep.add(path)
  }
  return new Map([...files].filter(([path]) => keep.has(path)))
}

function list(files: Map<string, Buffer>): string[] {
  return [...files].filter(([path]) => /^flows\/[^/]+\.yaml$/.test(path)).sort(([a], [b]) => a.localeCompare(b)).map(([path, data]) => {
    const doc = yaml(data.toString("utf8")) as Doc | undefined
    return `${path.slice("flows/".length, -".yaml".length).padEnd(20)} ${String(doc?.title ?? doc?.description ?? "")}`.trimEnd()
  })
}

const PROVIDERS = ["opencode", "claude", "codex", "gemini", "mock"] as const
/** The flags of these command providers were never checked against their CLI. */
const UNCHECKED = new Set(["codex", "gemini"])

const onPath = (bin: string) => (process.env.PATH ?? "").split(delimiter).some((dir) => {
  if (!dir) return false
  try {
    accessSync(join(dir, bin), constants.X_OK)
    return statSync(join(dir, bin)).isFile()
  } catch { return false }
})

/** The commented block of a command provider in the template config. */
const commented = (name: string) => new RegExp(`^  # ${name}:\\r?\\n(?:  #   .*(?:\\r?\\n|$))+`, "m")

const offers = (text: string, name: string) => !!(yaml(text) as { providers?: Doc } | null)?.providers?.[name] || commented(name).test(text)

/** `text` with `name` defined as a provider and made the default. */
function withProvider(text: string, template: string, name: string): string {
  let out = text
  const given = yaml(out) as { providers?: Doc } | null
  if (!given?.providers?.[name]) {
    // A project made for scripts alone has no such block.
    if (given?.providers === undefined && !/^providers:/m.test(out)) out = `${out}${!out || out.endsWith("\n") ? "" : "\n"}providers:\n`
    const own = commented(name).exec(out)?.[0]
    const block = (own ?? commented(name).exec(template)?.[0])?.replace(/^  # /gm, "  ") ?? (name === "opencode" || name === "mock" ? `  ${name}:\n    type: ${name}\n` : undefined)
    if (!block || (!own && !/^providers:[ \t]*$/m.test(out))) throw new CliError(`add providers.${name} to .flows/config.yaml by hand, then run this again`)
    out = own ? out.replace(own, () => block) : out.replace(/^providers:[ \t]*\n/m, (head) => `${head}${block}`)
  }
  const line = `default_provider: ${name}`
  return /^default_provider:.*$/m.test(out) ? out.replace(/^default_provider:.*$/m, line) : `${out}${out.endsWith("\n") ? "" : "\n"}${line}\n`
}

async function choiceOfModels(dir: string, choice: Choice, text: string | undefined) {
  // Before the first init there is no config yet: the defaults ask `opencode` on PATH.
  const { config } = loadConfig(dir)
  if (text === undefined) return
  return pickModels(await catalogOf(dir, config), choice, config)
}

/** The one asked for, else the one already set, else the first CLI found on PATH. */
function choose(context: Context, flag: string | undefined, existing: string | undefined, template: string): string | undefined {
  if (flag !== undefined) return flag
  if (existing !== undefined) return
  const found = PROVIDERS.find((name) => name !== "mock" && offers(template, name) && onPath(name))
  const name = found ?? (offers(template, "mock") ? "mock" : undefined)
  if (name) context.out(found ? `provider  ${name} (found on PATH)` : "provider  mock: no agent CLI found on PATH (opencode, claude, codex, gemini); pick one with --provider")
  return name
}

/** The stable aliases `claude --model` takes. The other command providers publish none that was checked here. */
const CLAUDE_MODELS = { builder: "sonnet", reviewer: "opus", writer: "sonnet" }

/** The template's `models:` names opencode models, which a command provider cannot run. */
function commandModels(text: string, name: string): string {
  if (name === "claude") {
    const picked = Object.fromEntries(Object.entries(CLAUDE_MODELS).map(([role, ref]) => [role, { ref }])) as NonNullable<Parameters<typeof templateModels>[1]>
    // One maker: the reviewer is another model of it than the builder.
    return withOneMaker(templateModels(text, picked, ""))
  }
  const roles = Object.keys(CLAUDE_MODELS).map((role) => `#   ${role}: <a name ${name} takes>\n`).join("")
  return templateModels(text, undefined, "").replace(/^# Not chosen:[\s\S]*?provider\/model\n(?=(?!#   )|$)/m, `# Not chosen: give model names that ${name} takes (see \`${name} --help\`), then remove the #.\n# models:\n${roles}`)
}

function advise(context: Context, root: string, name: string) {
  if (UNCHECKED.has(name)) context.err(`warning: the flags of the ${name} provider are NOT CHECKED: see its comment in .flows/config.yaml`)
  if (name === "opencode" || name === "mock") return
  const models = Object.entries(loadConfig(root).config.models ?? {})
  const foreign = models.filter(([, refs]) => refs[0]!.includes("/"))
  if (foreign.length) context.err(`warning: ${name} cannot run the opencode models that \`models:\` in .flows/config.yaml names (${foreign.map(([role, refs]) => `${role}: ${refs[0]}`).join(", ")}). Change them to models ${name} takes before the first run, or pick --provider opencode, or mock to try the flows with no model`)
  else if (!models.length) context.err(`warning: before the first run, name ${name} models under \`models:\` in .flows/config.yaml (the lines are there, commented out)`)
  if (name !== "claude") return
  if (loadConfig(root).config.independence === "model") context.out(`note      ${oneMakerWords("claude")}`)
  else context.err("warning: claude runs Anthropic models only, so a review with independent_of is refused (same_family): set independence: model in .flows/config.yaml to accept another Claude model, or use a second provider")
}

/** Asked for by name on the command line and shipped with openflow, so it is not asked again. */
function addBuiltin(context: Context, root: string, name: string) {
  const lock = readLock(root)
  if (lock.has(name)) return context.out(`${name} is already installed: openflow packs update ${name}`)
  const source = { type: "builtin", location: name } as const
  const pack = fetchPack(source, packsDir(), root)
  const changes = planAdd(root, lock, pack, source, [])
  showPack(context, root, loadConfig(root).config, pack)
  showChanges(context, changes)
  if (changes.conflicts.length) throw new CliError(`${name} is not installed: see openflow add ${name}`)
  install(context, root, changes, name)
}

export const init: Command = async (context, argv) => {
  const args = parse(argv, { force: "boolean", template: "string", provider: "string", models: "string", list: "boolean", pack: "list" }, 0, 1, USAGE.init)
  const flag = args.text("provider")
  if (flag !== undefined && !(PROVIDERS as readonly string[]).includes(flag)) throw new CliError(`--provider takes one of ${PROVIDERS.join(", ")}, got ${flag}`)
  const asked = args.text("models")
  if (asked !== undefined && !(CHOICES as readonly string[]).includes(asked)) throw new CliError(`--models takes one of ${CHOICES.join(", ")}, got ${asked}`)
  const all = templateFiles(templatesDir())
  if (args.flag("list")) {
    for (const line of list(all)) context.out(line)
    return 0
  }
  const packs = args.list("pack")
  if (packs.length && args.text("template") !== undefined) throw new CliError("--pack and --template do not go together")
  for (const pack of packs) if (!builtinNames(packsDir()).includes(pack)) {
    throw new CliError(`--pack takes a built-in pack (${builtinNames(packsDir()).join(", ")}); for a folder or a git address run openflow init, then openflow add ${pack}`)
  }
  const target = resolve(context.cwd, args.args[0] ?? ".")
  if (existsSync(target) && !statSync(target).isDirectory()) throw new CliError(`${target} is not a directory`)
  mkdirSync(target, { recursive: true })
  const dir = realpathSync(boardRoot(target))
  if (isLinkedWorktree(target) && dir !== realpathSync(target)) throw new CliError(`${target} is a linked git worktree of ${dir}: run openflow init there`)

  const template = args.text("template")
  const shared = () => new Map([...all].filter(([path]) => path === "config.yaml" || path === ".gitignore"))
  const files = packs.length ? shared() : template === undefined ? all : closure(all, template)
  const wanted = Object.fromEntries([...files].map(([path, data]) => [`.flows/${path}`, data]))
  const bundle = join(packageRoot(), "dist", "flow-plugin.js")
  if (existsSync(bundle)) wanted[PLUGIN_PATH] = readFileSync(bundle)
  else context.err("the opencode plugin is not built (npm run build): skipped")

  const record = join(dir, INSTALL)
  const previous = existsSync(record) ? (JSON.parse(readFileSync(record, "utf8")) as { files: Record<string, string> }).files : {}
  const CONFIG = ".flows/config.yaml"
  const configFile = join(dir, CONFIG)
  const existing = existsSync(configFile) ? readFileSync(configFile, "utf8") : undefined
  const packaged = wanted[CONFIG]?.toString("utf8")
  let chosen: string | undefined
  if (packaged !== undefined) {
    const current = existing === undefined ? undefined : /^default_provider:[ \t]*([A-Za-z0-9_-]+)/m.exec(existing)?.[1]
    // `--models` writes opencode model names.
    chosen = choose(context, flag ?? (asked && existing === undefined ? "opencode" : undefined), existing === undefined ? undefined : current ?? "", packaged)
    const keep = chosen ?? current
    if (keep && offers(packaged, keep)) {
      let text = withProvider(packaged, packaged, keep)
      if ((keep === "claude" && (asked === undefined || asked === "claude")) || (UNCHECKED.has(keep) && asked === undefined)) text = commandModels(text, keep)
      wanted[CONFIG] = Buffer.from(text)
    }
  }

  const written = chosen === "claude" && asked === "claude"
  const models = asked === undefined || written ? undefined : await choiceOfModels(dir, asked as Choice, existing ?? wanted[CONFIG]?.toString("utf8"))
  const levelled = (text: string) => (models?.independence ? withOneMaker(text) : text)
  if (models && wanted[CONFIG]) wanted[CONFIG] = Buffer.from(levelled(templateModels(wanted[CONFIG]!.toString("utf8"), models.picked, models.notes[0] ?? "")))

  const { plan, files: hashes, report } = planFiles(dir, wanted, previous, args.flag("force"))
  // An edited config is left alone, except for the provider that was asked for.
  if (flag !== undefined && existing !== undefined && report.skipped.some((s) => s.path === CONFIG)) {
    plan.push({ path: CONFIG, data: withProvider(existing, packaged!, flag) })
    context.out(`provider  default_provider set to ${flag} in ${CONFIG}`)
  }
  // An edited config keeps everything but the three roles.
  if (models && existing !== undefined && report.skipped.some((s) => s.path === CONFIG)) {
    const planned = plan.find((p) => p.path === CONFIG)
    const text = planned ? String(planned.data) : existing
    const next = models.picked ? levelled(editModels(text, models.picked)) : hasModels(text) ? text : templateModels(text, undefined, models.notes[0] ?? "")
    if (next === text && !models.picked) models.notes.push(`models: in ${CONFIG} is left as it is`)
    else if (planned) planned.data = next
    else if (next !== text) plan.push({ path: CONFIG, data: next })
  }
  // A file already identical to the template is ours too.
  for (const path of report.unchanged) hashes[path] = createHash("sha256").update(wanted[path]!).digest("hex")

  const ignore = join(dir, ".gitignore")
  const old = existsSync(ignore) ? readFileSync(ignore, "utf8") : ""
  const have = new Set(old.split("\n").map((line) => line.trim()))
  const missing = IGNORE.filter((line) => !have.has(line))
  if (missing.length) plan.push({ path: ".gitignore", data: `${old}${old && !old.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n` })
  // Two machines that add to the same record's history merge without a conflict.
  const attributes = join(dir, ".flows", ".gitattributes")
  const set = existsSync(attributes) ? readFileSync(attributes, "utf8") : ""
  if (!set.includes("records/**/*.log.jsonl")) plan.push({ path: ".flows/.gitattributes", data: `${set}${set && !set.endsWith("\n") ? "\n" : ""}records/**/*.log.jsonl merge=union\n` })
  plan.push({ path: INSTALL, data: `${JSON.stringify({ version: version(), files: hashes }, null, 2)}\n` })
  applyPlan(dir, plan)

  for (const path of report.created) context.out(`created   ${path}`)
  for (const path of report.updated) context.out(`updated   ${path}`)
  for (const { path, reason } of report.skipped) context.out(`skipped   ${path}: ${reason.replace("OpenBoard", "OpenFlow").replace("; use --force to replace", "")}`)
  context.out(`openflow ${version()} in ${dir}: ${report.created.length} created, ${report.updated.length} updated, ${report.unchanged.length} unchanged, ${report.skipped.length} skipped`)
  if (models) sayPick(context, dir, models)
  else if (chosen === "opencode" && existing === undefined) context.out("models    openflow models pick chooses them from what you are signed in to")
  if (sandboxStatus(loadConfig(dir).config.sandbox) === "unavailable") {
    context.err(`warning: no usable sandbox, so script nodes fail with sandbox_unavailable: ${sandboxAdvice()}, or set "sandbox: false" on them`)
  }
  for (const pack of packs) addBuiltin(context, dir, pack)
  // Last, so that it is not lost above the list of what a pack wrote.
  if (chosen) advise(context, dir, chosen)
  return 0
}
