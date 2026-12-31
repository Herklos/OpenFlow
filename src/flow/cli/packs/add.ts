// `openflow add`, and what `init --pack` shares with it.
import { join } from "node:path"
import { loadConfig, loadDomains, loadFlows } from "../../def/index.ts"
import { readLock, type Lock } from "../../packs/lock.ts"
import { planWithNeeded, type Part } from "../../packs/needs.ts"
import { apply, planAdd, type Changes } from "../../packs/plan.ts"
import type { Pack } from "../../packs/manifest.ts"
import { fetchPack, sourceOf, type Source } from "../../packs/source.ts"
import { loadKinds } from "../../records/kinds.ts"
import { CliError, formatProblem, packageRoot, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { confirm, hasTerminal, showParts } from "./show.ts"

export const packsDir = () => process.env.OPENFLOW_PACKS || join(packageRoot(), "templates", "packs")

/** Errors that the files just written, or left, now have. */
export function report(context: Context, root: string, paths: string[]): boolean {
  const { config, problems } = loadConfig(root)
  const flows = loadFlows(root, config)
  const sources = problems.flatMap((p) => (p.file ? [{ file: p.file, problems: [p] }] : []))
  const all = [...flows, ...loadKinds(root), ...loadDomains(root, flows), ...sources]
  const found = all.filter((one) => paths.includes(one.file)).flatMap((one) => one.problems.filter((p) => p.severity === "error").map((p) => formatProblem(one.file, p)))
  for (const line of found) context.err(line)
  if (found.length) context.err("warning: what is listed above is not valid here: fix it, then check with openflow validate")
  return !found.length
}

/** The pack and those it needs that are missing: nothing is written yet. */
export function planInstall(root: string, lock: Lock, pack: Pack, source: Source, replace: string[] = []) {
  return planWithNeeded(root, packsDir(), lock, pack, (lock, pending) => planAdd(root, lock, pack, source, replace, pending), replace)
}

export const installedLine = ({ pack, changes }: Part) => `installed ${pack.manifest.name}: ${changes.writes.length} files`

export function install(context: Context, root: string, parts: Part[], changes: Changes) {
  apply(root, changes)
  for (const part of parts) context.out(installedLine(part))
  const flows = changes.writes.map((w) => /^flows\/([^/]+)\.yaml$/.exec(w.path)?.[1]).filter(Boolean)
  report(context, root, changes.writes.map((w) => `.flows/${w.path}`))
  if (flows.length) context.out(`flows: ${flows.join(", ")}\nnext: openflow validate, openflow test, openflow list`)
}

export const add: Command = async (context, argv) => {
  const args = parse(argv, { yes: "boolean", "dry-run": "boolean", replace: "list" }, 1, 1, USAGE.add)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const asks = !args.flag("yes") && !args.flag("dry-run")
  if (asks && !hasTerminal()) context.out("nothing will be written: there is no terminal to ask on. This lists what --yes would install")
  const lock = readLock(root)
  const source = sourceOf(args.args[0]!, packsDir(), root, context.cwd)
  const pack = fetchPack(source, packsDir(), root)
  const replace = args.list("replace").map((path) => path.replace(/^(\.\/)?\.flows\//, ""))
  const { parts, all: changes } = planInstall(root, lock, pack, source, replace)
  showParts(context, root, config, parts)
  if (pack.ignored.length) context.out(`not copied: ${pack.ignored.slice(0, 10).map((p) => JSON.stringify(p)).join(", ")}${pack.ignored.length > 10 ? ", ..." : ""}`)
  if (changes.conflicts.length) {
    throw new CliError(`nothing written: ${changes.conflicts.length} file${changes.conflicts.length > 1 ? "s differ" : " differs"}. Rename yours, or take the pack's with ${changes.conflicts.map((c) => `--replace ${c.path}`).join(" ")}`)
  }
  if (args.flag("dry-run")) {
    context.out("dry run: nothing written")
    return 0
  }
  if (!(await confirm(context, "Install?", args.flag("yes")))) return 1
  install(context, root, parts, changes)
  return 0
}
