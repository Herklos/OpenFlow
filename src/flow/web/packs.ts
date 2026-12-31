// The packs for the web page: what there is, what one would write, and adding or updating a built-in one.
// The page names a built-in pack only: never a folder or an address.
import { join } from "node:path"
import { packsDir } from "../cli/packs/add.ts"
import { loadConfig } from "../def/index.ts"
import { LOCK, readLock, type Installed, type Lock } from "../packs/lock.ts"
import { PackError, readPack, type Pack } from "../packs/manifest.ts"
import { planWithNeeded, type Part } from "../packs/needs.ts"
import { apply, changed, current, hashOf, planAdd, planUpdate, type Changes } from "../packs/plan.ts"
import { builtinNames } from "../packs/source.ts"
import { actionsOf, needsOf, triggersOf } from "../packs/summary.ts"
import type { PackInstallPayload, PackPlanPayload, PackRow, PacksPayload } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"

/** A broken lock or a link in the way is for the person to mend, and says how. */
function reading<T>(read: () => T): T {
  try { return read() } catch (error) {
    if (error instanceof PackError) throw new HttpError(409, "pack_refused", error.message)
    throw error
  }
}

/** The names a pack brings in one folder, each with the title its file gives. */
function parts(root: string, pack: Pack | undefined, paths: string[], folder: string, ending = "yaml") {
  const found = paths.flatMap((path) => new RegExp(`^${folder}/([^/]+)\\.${ending}$`).exec(path)?.[1] ?? []).sort()
  return found.map((name) => {
    const path = `${folder}/${name}.${ending}`
    const text = (pack?.files.get(path) ?? current(root, path))?.toString("utf8") ?? ""
    const title = /^title:[ \t]*(.+?)[ \t]*$/m.exec(text)?.[1]?.replace(/^(["'])(.*)\1$/, "$2")
    return { name, title: title || name }
  })
}

const edited = (root: string, one: Installed) =>
  Object.entries(one.files).filter(([path, hash]) => { const have = current(root, path); return !have || hashOf(have) !== hash }).length

function row(root: string, name: string, lock: Lock, pack: Pack | undefined): PackRow {
  const installed = lock.get(name)
  const paths = pack ? [...pack.files.keys()] : Object.keys(installed!.files)
  const about = pack?.manifest ?? { title: installed!.title, description: "", field: "", version: installed!.version }
  return {
    name, title: about.title, description: about.description, field: about.field, version: about.version, builtin: !!pack,
    installed: installed?.version ?? null, changed: installed ? edited(root, installed) : 0,
    flows: parts(root, pack, paths, "flows"), domains: parts(root, pack, paths, "domains"), kinds: parts(root, pack, paths, "kinds"), roles: parts(root, pack, paths, "roles", "md"),
    needs: pack ? needsOf(root, loadConfig(root).config, pack) : [],
  }
}

/** An installed pack from elsewhere may have the name of a built-in one: it is not that one. */
const elsewhere = (lock: Lock, name: string) => !!lock.get(name) && lock.get(name)!.source.type !== "builtin"

export function packList(root: string): PacksPayload {
  return reading(() => {
    const lock = readLock(root)
    const builtin = builtinNames(packsDir()).filter((name) => !elsewhere(lock, name))
    const others = [...lock.keys()].filter((name) => !builtin.includes(name))
    const packs = [
      ...builtin.map((name) => row(root, name, lock, readPack(join(packsDir(), name)))),
      ...others.map((name) => row(root, name, lock, undefined)),
    ]
    return { packs: packs.sort((a, b) => a.name.localeCompare(b.name)) }
  })
}

function planned(root: string, name: string): { lock: Lock; pack: Pack; parts: Part[]; changes: Changes } {
  if (!builtinNames(packsDir()).includes(name)) throw new HttpError(404, "unknown_pack", "There is no built-in pack of this name.")
  const lock = readLock(root)
  if (elsewhere(lock, name)) {
    throw new HttpError(409, "pack_elsewhere", `The installed pack ${name} does not come from openflow (see ${LOCK}).`, { next: `Update it with openflow packs update ${name}.` })
  }
  const pack = readPack(join(packsDir(), name))
  const source = { type: "builtin" as const, location: name }
  const { parts, all } = planWithNeeded(root, packsDir(), lock, pack, (lock, pending) => (lock.has(name) ? planUpdate(root, lock, name, pack, undefined, pending) : planAdd(root, lock, pack, source, [], pending)))
  return { lock, pack, parts, changes: all }
}

export function packPlan(root: string, name: string): Reply {
  return reading(() => {
    const { lock, pack, parts, changes } = planned(root, name)
    const packs = parts.map((part) => part.pack)
    const conflicting = new Set(changes.conflicts.map((c) => c.path))
    const files = [...new Map(packs.flatMap((one) => [...one.files]))].map(([path, data]): PackPlanPayload["files"][number] => {
      const have = current(root, path)
      return { path, state: conflicting.has(path) ? "changed" : !have ? "new" : hashOf(have) === hashOf(data) ? "same" : "changed" }
    })
    const also = packs.slice(0, -1).map((one) => ({ name: one.manifest.name, title: one.manifest.title, needs: needsOf(root, loadConfig(root).config, one) }))
    const plan: PackPlanPayload = { name, version: pack.manifest.version, installed: lock.get(name)?.version ?? null, also, files, deletes: changes.deletes, conflicts: changes.conflicts, triggers: packs.flatMap(triggersOf), actions: packs.flatMap(actionsOf) }
    return ok(plan)
  })
}

export function installPack(root: string, name: string): Reply {
  return reading(() => {
    const { lock, parts, changes } = planned(root, name)
    if (changes.conflicts.length) {
      throw new HttpError(409, "pack_conflicts", `Nothing was written: ${changes.conflicts.length} of its files are already there with other content.`, {
        problems: changes.conflicts.map(({ path, why }) => ({ path: `.flows/${path}`, message: why, severity: "error" as const })),
        next: `Rename yours, or run openflow add ${name} --replace <path> to take the pack's.`,
      })
    }
    const writes = !lock.has(name) || parts.length > 1 || changed(lock, name, changes)
    if (writes) apply(root, changes)
    const done: PackInstallPayload = {
      pack: row(root, name, readLock(root), readPack(join(packsDir(), name))),
      written: writes ? changes.writes.map((w) => w.path) : [], deleted: writes ? changes.deletes : [], kept: changes.kept,
    }
    return ok(done)
  })
}
