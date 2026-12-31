// What adding, updating and removing a pack would do to the files. Nothing here writes until `apply`.
import { createHash } from "node:crypto"
import { existsSync, lstatSync, readFileSync, rmdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { parse as yaml } from "yaml"
import { applyPlan, type Plan } from "../../install.ts"
import { packageRoot } from "../cli/common.ts"
import { loadKinds } from "../records/kinds.ts"
import type { KindDef } from "../types.ts"
import { LOCK, lockText, readLock, type Installed, type Lock } from "./lock.ts"
import { PackError, type Pack } from "./manifest.ts"
import type { Source } from "./source.ts"
import { writtenFields } from "./summary.ts"

export type Changes = {
  writes: { path: string; data: Buffer; how: "create" | "replace" | "new" }[]
  deletes: string[]
  /** Files that are there with other content: nothing is written while there is one. */
  conflicts: { path: string; why: string }[]
  /** Said to the person: files of theirs that are left as they are. */
  kept: { path: string; why: string }[]
  lock: Lock
  /** The lock and the files as they were when this was planned. */
  seen?: string
}

export const hashOf = (data: Buffer) => createHash("sha256").update(data).digest("hex")

/** The content of a file under .flows/, or undefined. A link on the way could lead a write out of the project. */
export function current(root: string, path: string): Buffer | undefined {
  const parts = [".flows", ...path.split("/")]
  for (let i = 1; i <= parts.length; i++) {
    const so = parts.slice(0, i).join("/")
    const stat = lstatSync(join(root, so), { throwIfNoEntry: false })
    if (!stat) return undefined
    if (stat.isSymbolicLink()) throw new PackError(`${so} is a link: packs do not write through links; replace it with a real file or folder`)
    if (i < parts.length ? !stat.isDirectory() : !stat.isFile()) throw new PackError(`${so} is in the way: it should be a ${i < parts.length ? "folder" : "file"}`)
  }
  return readFileSync(join(root, ".flows", path))
}

const stateOf = (root: string, { writes, deletes }: Changes) =>
  JSON.stringify([lockText(readLock(root)), ...[...writes.map((w) => w.path), ...deletes].map((path) => { const data = current(root, path); return data ? hashOf(data) : null })])

/** What earlier packs of the same go will write, which is not on disk yet. */
export type Pending = Map<string, Buffer>
const there = (root: string, path: string, pending: Pending) => pending.get(path) ?? current(root, path)

/** Someone may be asked between planning and writing: what changed meanwhile would be lost. */
export const planned = (root: string, changes: Changes): Changes => ({ ...changes, seen: stateOf(root, changes) })

/** The kinds that a shipped kind links to. */
function linkedKinds(source: string): string[] {
  const { fields = {} } = yaml(source) as { fields?: Record<string, { type?: string; kind?: string }> }
  return Object.values(fields).flatMap(({ type, kind }) => (type === "link" && kind ? [kind] : []))
}

/** What to say of a kind the project has already: nothing, unless the pack writes fields it does not have. */
function lacking(own: KindDef, pack: Pack): string | undefined {
  const missing = [...writtenFields(pack, own.name)].filter(([name]) => name !== "title" && name !== "status" && !Object.hasOwn(own.fields, name))
  if (!missing.length) return
  const flows = [...new Set(missing.flatMap(([, by]) => by))]
  const [which, rest] = flows.length > 1 ? ["flows", "those flows do"] : ["flow", "that flow does"]
  return `your own kind; it lacks ${missing.map(([name]) => name).join(", ")}, which the ${which} ${flows.join(", ")} write${flows.length > 1 ? "" : "s"}: ${rest} not run until you add ${missing.length > 1 ? "them" : "it"}`
}

/**
 * A built-in kind that the pack links to is written when the project has none of that name, and with it the built-in
 * kinds it links to itself. It belongs to the project, not to the pack: no lock holds it, so updating or removing a
 * pack never touches it.
 */
function needKinds(root: string, pack: Pack, changes: Changes, pending: Pending) {
  if (!pack.manifest.needs_kinds.length) return
  const have = loadKinds(root)
  const names = new Set(pack.manifest.needs_kinds)
  // A set goes on with what is added while it is read.
  for (const name of names) {
    const path = `kinds/${name}.yaml`
    if (pack.files.has(path)) continue
    if (there(root, path, pending) !== undefined) {
      const own = have.find((kind) => kind.name === name)?.def
      const why = own && lacking(own, pack)
      if (why) changes.kept.push({ path, why })
      continue
    }
    const builtin = join(packageRoot(), "templates", "kinds", `${name}.yaml`)
    if (!existsSync(builtin)) throw new PackError(`the pack needs the kind "${name}", which this openflow does not have: update openflow`)
    const data = readFileSync(builtin)
    const text = data.toString("utf8")
    const { prefix } = yaml(text) as { prefix: string }
    const taken = have.find((kind) => kind.def?.prefix === prefix)
    if (taken) throw new PackError(`the pack needs the kind "${name}", whose records have the prefix ${prefix}, and your kind "${taken.name}" has that prefix: write .flows/${path} yourself with another prefix, then run this again`)
    changes.writes.push({ path, data, how: "create" })
    for (const linked of linkedKinds(text)) names.add(linked)
  }
}

const others = (lock: Lock, name: string) => [...lock].filter(([other]) => other !== name)

export function planAdd(root: string, lock: Lock, pack: Pack, source: Source, replace: string[], pending: Pending = new Map()): Changes {
  const { name, version, title } = pack.manifest
  if (lock.has(name)) throw new PackError(`${name} is already installed: openflow packs update ${name}`)
  const changes: Changes = { writes: [], deletes: [], conflicts: [], kept: [], lock: new Map(lock) }
  const files: Record<string, string> = {}
  const replaced = new Set<string>()
  for (const [path, data] of pack.files) {
    const have = there(root, path, pending)
    files[path] = hashOf(data)
    if (have === undefined) changes.writes.push({ path, data, how: "create" })
    else if (hashOf(have) !== files[path]) {
      const owner = others(lock, name).find(([, one]) => one.files[path] !== undefined)?.[0]
      if (replace.includes(path)) {
        replaced.add(path)
        changes.writes.push({ path, data, how: "replace" })
      } else changes.conflicts.push({ path, why: owner ? `installed by the pack ${owner}, with other content` : "is already there, with other content" })
    }
  }
  needKinds(root, pack, changes, pending)
  changes.lock.set(name, { version, title, source, ...from(pack), files })
  // A replaced file is no longer the one the other pack wrote.
  for (const [other, one] of others(lock, name)) {
    if ([...replaced].some((path) => one.files[path] !== undefined)) changes.lock.set(other, { ...one, files: Object.fromEntries(Object.entries(one.files).filter(([path]) => !replaced.has(path))) })
  }
  return planned(root, changes)
}

const from = ({ commit, manifest: { needs_packs } }: Pack) => ({ ...(commit === undefined ? {} : { commit }), ...(needs_packs.length ? { needs_packs } : {}) })

/** `source` is another tag, branch or commit to take it from, from now on. */
export function planUpdate(root: string, lock: Lock, name: string, pack: Pack, source: Source = lock.get(name)!.source, pending: Pending = new Map()): Changes {
  const installed = lock.get(name)!
  if (pack.manifest.name !== name) throw new PackError(`the source of ${name} now holds a pack named ${pack.manifest.name}: remove ${name} and add that one`)
  const changes: Changes = { writes: [], deletes: [], conflicts: [], kept: [], lock: new Map(lock) }
  const files: Record<string, string> = {}
  for (const [path, data] of pack.files) {
    const have = there(root, path, pending)
    const want = hashOf(data)
    const was = installed.files[path]
    files[path] = want
    if (have === undefined) {
      if (was === undefined) changes.writes.push({ path, data, how: "create" })
      else changes.kept.push({ path, why: "you deleted it: not written again" })
      continue
    }
    const now = hashOf(have)
    if (now === want) continue
    if (now === was) changes.writes.push({ path, data, how: "replace" })
    else if (was !== want) changes.writes.push({ path: `${path}.new`, data, how: "new" })
  }
  for (const [path, was] of Object.entries(installed.files)) {
    if (pack.files.has(path)) continue
    const have = current(root, path)
    if (have === undefined || others(lock, name).some(([, one]) => one.files[path] !== undefined)) continue
    if (hashOf(have) === was) changes.deletes.push(path)
    else changes.kept.push({ path, why: "no longer in the pack; you changed it, so it stays" })
  }
  needKinds(root, pack, changes, pending)
  const { version, title } = pack.manifest
  changes.lock.set(name, { version, title, source, ...from(pack), files })
  return planned(root, changes)
}

export function planRemove(root: string, lock: Lock, name: string): Changes {
  const needing = others(lock, name).filter(([, one]) => one.needs_packs?.includes(name)).map(([other]) => other)
  if (needing.length) throw new PackError(`${name} is needed by ${needing.join(", ")}: remove ${needing.length > 1 ? "them" : "it"} first. Nothing was removed`)
  const changes: Changes = { writes: [], deletes: [], conflicts: [], kept: [], lock: new Map(lock) }
  for (const [path, was] of Object.entries(lock.get(name)!.files)) {
    const have = current(root, path)
    if (have === undefined) continue
    const owner = others(lock, name).find(([, one]) => one.files[path] !== undefined)?.[0]
    if (owner) changes.kept.push({ path, why: `also part of the pack ${owner}` })
    else if (hashOf(have) === was) changes.deletes.push(path)
    else changes.kept.push({ path, why: "you changed it" })
  }
  changes.lock.delete(name)
  return planned(root, changes)
}

/** A newer commit that changes nothing of the pack is nothing to ask about. */
const kept = (one: Installed | undefined) => JSON.stringify(one && { ...one, commit: undefined })

export const changed = (lock: Lock, name: string, changes: Changes) =>
  changes.writes.length > 0 || changes.deletes.length > 0 || kept(lock.get(name)) !== kept(changes.lock.get(name))

export function apply(root: string, changes: Changes): void {
  if (changes.conflicts.length) throw new PackError("nothing written: there are conflicts")
  if (changes.seen !== stateOf(root, changes)) throw new PackError("nothing written: the files or packs.lock changed since this was shown; run the command again")
  const plan: Plan = [
    ...changes.writes.map(({ path, data }) => ({ path: `.flows/${path}`, data })),
    ...changes.deletes.map((path) => ({ path: `.flows/${path}` })),
    { path: LOCK, data: lockText(changes.lock) },
  ]
  applyPlan(root, plan)
  // Folders the pack leaves empty go too, the top ones of .flows/ included.
  for (const path of changes.deletes) {
    for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) {
      try { rmdirSync(join(root, ".flows", dir)) } catch { break }
    }
  }
}
