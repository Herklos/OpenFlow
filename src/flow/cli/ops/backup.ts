// `backup`, `restore` and `repair`.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve, sep } from "node:path"
import { hostStatus } from "../../host/index.ts"
import { collect, pack, unpack } from "../../ops/archive.ts"
import { repairRun } from "../../ops/repair.ts"
import { restore as put } from "../../ops/restore.ts"
import { CliError, parse, projectConfig, projectRoot, runId, USAGE, type Command } from "../common.ts"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

export const backup: Command = (context, argv) => {
  const args = parse(argv, {}, 0, 1, USAGE.backup)
  const root = projectRoot(context.cwd)
  const now = new Date()
  const stamp = now.toLocaleString("sv-SE").replace(/[-:]/g, "").replace(" ", "-")
  const file = resolve(context.cwd, args.args[0] ?? `openflow-backup-${basename(root)}-${stamp}.gz`)
  if (file.startsWith(join(root, ".flows") + sep)) throw new CliError("write the backup outside .flows/")
  if (existsSync(file)) throw new CliError(`${file} already exists: name another file`)
  const worktrees = projectConfig(root).worktrees_dir
  const found = collect(root, worktrees ? [resolve(root, worktrees)] : [])
  // It holds everything the runs saw, so nobody else gets to read it.
  writeFileSync(file, pack({ project: basename(root), created_at: now.toISOString(), entries: found.entries, broken: found.broken }), { flag: "wx", mode: 0o600 })
  const runs = found.entries.filter((e) => e.path.endsWith("/events.ndjson")).length
  context.out(`wrote ${file}: ${plural(found.entries.length, "file")}, ${plural(runs, "run")}`)
  context.out(`left out: ${found.secrets ? ".flows/secrets.env and other *.env files (keep your own copy of the secrets), " : ""}caches, the lock and gestures not yet applied`)
  if (found.links.length) context.err(`warning: links are not followed and not in the backup: ${found.links.join(", ")}`)
  for (const run of found.broken) context.err(`warning: the journal of ${run} is damaged; it is in the backup as it is. openflow repair ${run} cuts it at the last good event`)
  if (hostStatus(root).running) context.err("note: a host is running, so a run at work is saved as it was just now")
  return 0
}

export const restore: Command = (context, argv) => {
  const args = parse(argv, { force: "boolean" }, 1, 1, USAGE.restore)
  let root = context.cwd
  try { root = projectRoot(context.cwd) } catch { /* a folder without a project yet */ }
  const file = resolve(context.cwd, args.args[0]!)
  if (!existsSync(file)) throw new CliError(`no file ${file}`)
  const archive = unpack(readFileSync(file))
  const done = put(root, archive, args.flag("force"))
  context.out(`restored ${plural(done.written, "file")} from the backup of ${archive.project} (${archive.created_at.slice(0, 16).replace("T", " ")} UTC) into ${join(root, ".flows")}`)
  if (done.replaced) context.out(`replaced ${plural(done.replaced, "file")} that differed`)
  for (const run of archive.broken) context.err(`warning: the journal of ${run} was already damaged when backed up: openflow repair ${run}`)
  if (done.unfinished.length) context.out(`${plural(done.unfinished.length, "run")} not finished: openflow up carries ${done.unfinished.length === 1 ? "it" : "them"} on from where the backup was made. To stop one: openflow pause <run>`)
  context.out("next: put the secrets back in .flows/secrets.env if the project uses any, then openflow doctor")
  return 0
}

export const repair: Command = (context, argv) => {
  const args = parse(argv, {}, 1, 1, USAGE.repair)
  const root = projectRoot(context.cwd)
  const id = runId(root, args.args[0]!)
  const done = repairRun(root, id)
  if (!done.cut) {
    context.out(`nothing to repair: the journal of ${id} is whole`)
    return 0
  }
  context.out(`cut ${id} after event ${done.kept} (${done.why})`)
  context.out(`${plural(done.lines, "line")} cut (${done.types.join(", ")}), kept in ${done.file}`)
  if (done.paused) {
    context.out("the run is paused. Steps whose end was cut off run again, and may send their writes a second time:")
    context.out(`check the cut lines, then openflow resume ${id}, or openflow cancel ${id}`)
  } else context.out(`the run is ${done.status}: openflow status ${id}`)
  return 0
}
