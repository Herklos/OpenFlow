// `needs_packs`: the built-in packs that a pack builds on, planned and written together with it.
import type { Lock } from "./lock.ts"
import { PackError, type Pack } from "./manifest.ts"
import { planAdd, planned, type Changes, type Pending } from "./plan.ts"
import { builtinNames, fetchPack, type Source } from "./source.ts"

export type Part = { pack: Pack; changes: Changes }

/** Those the project does not have, each after the ones it needs itself. An installed one is left as it is. */
function missing(root: string, packs: string, lock: Lock, main: Pack): { pack: Pack; source: Source }[] {
  const found = new Map<string, { pack: Pack; source: Source }>()
  const walk = (pack: Pack, path: string[]) => {
    for (const name of pack.manifest.needs_packs) {
      if (path.includes(name)) throw new PackError(`packs need each other in a circle: ${[...path.slice(path.indexOf(name)), name].join(" needs ")}`)
      if (!builtinNames(packs).includes(name)) throw new PackError(`the pack ${pack.manifest.name} needs the pack "${name}", which is no built-in pack of this openflow`)
      if (lock.has(name) || found.has(name)) continue
      const source: Source = { type: "builtin", location: name }
      const needed = fetchPack(source, packs, root)
      walk(needed, [...path, name])
      found.set(name, { pack: needed, source })
    }
  }
  walk(main, [main.manifest.name])
  return [...found.values()]
}

/**
 * One set of changes for each pack, each planned on top of those before it, and `all` of them to apply at once.
 * `own` plans the pack that was asked for, which comes last.
 */
export function planWithNeeded(root: string, packs: string, lock: Lock, pack: Pack, own: (lock: Lock, pending: Pending) => Changes, replace: string[] = []): { parts: Part[]; all: Changes } {
  const parts: Part[] = []
  const pending: Pending = new Map()
  let next = lock
  const take = (pack: Pack, changes: Changes) => {
    parts.push({ pack, changes })
    next = changes.lock
    for (const { path, data } of changes.writes) pending.set(path, data)
  }
  for (const one of missing(root, packs, lock, pack)) take(one.pack, planAdd(root, next, one.pack, one.source, replace, pending))
  take(pack, own(next, pending))
  const each = <T extends { path: string }>(of: (changes: Changes) => T[]) => [...new Map(parts.flatMap((p) => of(p.changes)).map((one) => [one.path, one])).values()]
  const writes = each((c) => c.writes)
  const unused = replace.find((path) => !writes.some((w) => w.path === path && w.how === "replace"))
  if (unused !== undefined) throw new PackError(`--replace ${unused}: that file is not in conflict`)
  const all: Changes = { writes, deletes: parts.flatMap((p) => p.changes.deletes), conflicts: each((c) => c.conflicts), kept: each((c) => c.kept), lock: next }
  return { parts, all: planned(root, all) }
}
