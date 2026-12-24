// `openflow init`: the plugin bundle and the templates, without ever overwriting an edited file.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { parse as yaml } from "yaml"
import { applyPlan, planFiles } from "../../install.ts"
import { boardRoot, isLinkedWorktree } from "../../root.ts"
import { CliError, packageRoot, parse, version, type Command } from "./common.ts"

export const PLUGIN_PATH = ".opencode/plugins/openflow.js"
export const INSTALL = ".flows/install.json"
const IGNORE = [".flows/runs/", ".flows/inbox/", ".flows/state/", ".flows/.lock"]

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
      else if (key === "skills" && Array.isArray(item)) {
        for (const skill of item) for (const path of files.keys()) if (path.startsWith(`skills/${skill}/`)) add(path)
      } else walk(item)
    }
  }
  add(".gitignore")
  add("config.yaml")
  add(`flows/${name}.yaml`)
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

export const init: Command = (context, argv) => {
  const args = parse(argv, { force: "boolean", template: "string", list: "boolean" }, 0, 1, "init [dir] [--force] [--template <name>] [--list]")
  const all = templateFiles(templatesDir())
  if (args.flag("list")) {
    for (const line of list(all)) context.out(line)
    return 0
  }
  const target = resolve(context.cwd, args.args[0] ?? ".")
  if (existsSync(target) && !statSync(target).isDirectory()) throw new CliError(`${target} is not a directory`)
  mkdirSync(target, { recursive: true })
  const dir = realpathSync(boardRoot(target))
  if (isLinkedWorktree(target) && dir !== realpathSync(target)) throw new CliError(`${target} is a linked git worktree of ${dir}: run openflow init there`)

  const template = args.text("template")
  const files = template === undefined ? all : closure(all, template)
  const wanted = Object.fromEntries([...files].map(([path, data]) => [`.flows/${path}`, data]))
  const bundle = join(packageRoot(), "dist", "flow-plugin.js")
  if (existsSync(bundle)) wanted[PLUGIN_PATH] = readFileSync(bundle)
  else context.err("the opencode plugin is not built (npm run build): skipped")

  const record = join(dir, INSTALL)
  const previous = existsSync(record) ? (JSON.parse(readFileSync(record, "utf8")) as { files: Record<string, string> }).files : {}
  const { plan, files: hashes, report } = planFiles(dir, wanted, previous, args.flag("force"))
  // A file already identical to the template is ours too.
  for (const path of report.unchanged) hashes[path] = createHash("sha256").update(wanted[path]!).digest("hex")

  const ignore = join(dir, ".gitignore")
  const old = existsSync(ignore) ? readFileSync(ignore, "utf8") : ""
  const have = new Set(old.split("\n").map((line) => line.trim()))
  const missing = IGNORE.filter((line) => !have.has(line))
  if (missing.length) plan.push({ path: ".gitignore", data: `${old}${old && !old.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n` })
  plan.push({ path: INSTALL, data: `${JSON.stringify({ version: version(), files: hashes }, null, 2)}\n` })
  applyPlan(dir, plan)

  for (const path of report.created) context.out(`created   ${path}`)
  for (const path of report.updated) context.out(`updated   ${path}`)
  for (const { path, reason } of report.skipped) context.out(`skipped   ${path}: ${reason.replace("OpenBoard", "OpenFlow").replace("; use --force to replace", "")}`)
  context.out(`openflow ${version()} in ${dir}: ${report.created.length} created, ${report.updated.length} updated, ${report.unchanged.length} unchanged, ${report.skipped.length} skipped`)
  return 0
}
