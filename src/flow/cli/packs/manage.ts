// `openflow packs`, `packs update` and `packs remove`.
import { join } from "node:path"
import { readLock } from "../../packs/lock.ts"
import { readPack } from "../../packs/manifest.ts"
import { planWithNeeded } from "../../packs/needs.ts"
import { apply, changed, planRemove, planUpdate } from "../../packs/plan.ts"
import { diffOf } from "../../packs/diff.ts"
import { builtinNames, checkRef, fetchPack } from "../../packs/source.ts"
import { didYouMean } from "../../def/check.ts"
import { clean, CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { add, installedLine, packsDir, report } from "./add.ts"
import { confirm, showChanges, showParts } from "./show.ts"

function rootOrNone(cwd: string): string | undefined {
  try { return projectRoot(cwd) } catch { return undefined }
}

function listPacks(context: Context, json: boolean) {
  const root = rootOrNone(context.cwd)
  const lock = root === undefined ? new Map() : readLock(root)
  if (json) {
    const builtin = builtinNames(packsDir()).map((name) => ({ name, description: readPack(join(packsDir(), name)).manifest.description }))
    const installed = [...lock].map(([name, one]) => ({ name, version: one.version, source: one.source, ...(one.commit ? { commit: one.commit } : {}), ...(one.needs_packs ? { needs_packs: one.needs_packs } : {}) }))
    return context.out(JSON.stringify({ builtin, installed }, null, 2))
  }
  context.out("built in:")
  for (const name of builtinNames(packsDir())) {
    const { manifest } = readPack(join(packsDir(), name))
    context.out(`  ${name.padEnd(12)} ${oneLine(manifest.description.split(/(?<=\.)\s/)[0]!, 200)}${lock.has(name) ? "  (installed)" : ""}`)
  }
  context.out(lock.size ? "installed:" : "installed: none (openflow add <name|folder|git address>)")
  for (const [name, one] of lock) context.out(`  ${name.padEnd(12)} ${oneLine(one.version).padEnd(8)} from ${one.source.type === "builtin" ? "openflow" : `${oneLine(one.source.location)}${one.source.ref ? ` at ${oneLine(one.source.ref)}` : ""}${one.commit ? ` (${oneLine(one.commit).slice(0, 12)})` : ""}`}`)
}

export const packs: Command = async (context, argv) => {
  // `openflow add`, for someone who found `update` and `remove` here.
  if (argv[0] === "add") return add(context, argv.slice(1))
  const args = parse(argv, { yes: "boolean", "dry-run": "boolean", json: "boolean", diff: "boolean", to: "string" }, 0, 2, USAGE.packs)
  const [action, name] = args.args
  if (action === undefined) {
    listPacks(context, args.flag("json"))
    return 0
  }
  if ((action !== "update" && action !== "remove") || (action === "remove" && name === undefined)) throw new CliError(`usage: openflow ${USAGE.packs}`)
  const root = projectRoot(context.cwd)
  let lock = readLock(root)
  if (name !== undefined && !lock.has(name)) throw new CliError(`no installed pack "${name}"${didYouMean(name, [...lock.keys()])}: openflow packs lists them`)
  const dry = args.flag("dry-run")

  if (action === "remove") {
    const changes = planRemove(root, lock, name!)
    showChanges(context, changes)
    if (dry) context.out("dry run: nothing removed")
    else {
      apply(root, changes)
      context.out(`removed ${name}: ${changes.deletes.length} files deleted, ${changes.kept.length} kept. Records and runs are not touched.`)
      report(context, root, changes.kept.map((k) => `.flows/${k.path}`))
    }
    return 0
  }

  const to = args.text("to")
  if (to !== undefined && (name === undefined || lock.get(name)!.source.type !== "git")) throw new CliError("--to names the tag, branch or commit of one pack that came from git: openflow packs update <name> --to v2")
  const names = name === undefined ? [...lock.keys()] : [name]
  if (!names.length) context.out("no packs installed")
  let failed = false
  for (const one of names) {
    try {
      const { ref: _, ...bare } = lock.get(one)!.source
      const source = to === undefined ? lock.get(one)!.source : { ...bare, ref: checkRef(to) }
      const pack = fetchPack(source, packsDir(), root)
      const { parts, all: changes } = planWithNeeded(root, packsDir(), lock, pack, (lock, pending) => planUpdate(root, lock, one, pack, source, pending))
      if (parts.length === 1 && !changed(lock, one, changes)) {
        context.out(`${one} ${oneLine(pack.manifest.version)}: up to date`)
        continue
      }
      showParts(context, root, projectConfig(root), parts)
      if (args.flag("diff")) context.out(clean(diffOf(root, changes)).trimEnd())
      else if (changes.writes.some((w) => w.how !== "create")) context.out("--diff shows the lines that change")
      if (dry) {
        context.out("dry run: nothing written")
        continue
      }
      if (!(await confirm(context, `Update ${one}?`, args.flag("yes")))) continue
      apply(root, changes)
      lock = changes.lock
      for (const part of parts.slice(0, -1)) context.out(installedLine(part))
      context.out(`updated ${one} to ${oneLine(pack.manifest.version)}`)
      if (changes.writes.some((w) => w.how === "new")) context.out("compare each .new file with yours, take what you want, then delete it")
      report(context, root, changes.writes.map((w) => `.flows/${w.path}`))
    } catch (error) {
      if (names.length === 1) throw error
      failed = true
      context.err(`openflow: ${one}: ${(error as Error).message}`)
    }
  }
  return failed ? 1 : 0
}
