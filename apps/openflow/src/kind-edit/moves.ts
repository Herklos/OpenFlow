// What saving a kind does to the records there are: which follow a new name, and which would be left behind.
import type { KindPayload } from "../../../../src/flow/web/contract.ts"
import { read } from "../edit/model/doc.ts"
import { fieldsOf, statusesOf } from "./model.ts"

export type Part = "statuses" | "fields"
/** Renames since the file was opened, by the name on disk. Undoing one leaves it here, where it no longer counts. */
export type Renames = Record<Part, { from: string; to: string }[]>
export const noRenames: Renames = { statuses: [], fields: [] }

export function rename(renames: Renames, part: Part, from: string, to: string): Renames {
  const list = renames[part]
  const known = list.some((one) => one.to === from)
  return { ...renames, [part]: known ? list.map((one) => (one.to === from ? { ...one, to } : one)) : [...list, { from, to }] }
}

const names = (source: string, part: Part): string[] => {
  const data = read(source) ?? {}
  return part === "statuses" ? statusesOf(data).map((s) => s.id) : fieldsOf(data).map((f) => f.name)
}

export type Fate = { name: string; count: number }
export type Plan = {
  /** Records take the new name. `count` may be none. */
  follow: (Fate & { part: Part; to: string })[]
  /** Records have a status that is gone: somebody says which one they take. */
  strays: Fate[]
  /** Fields that are gone: their values stay in the files and are no longer shown. */
  dropped: Fate[]
}

export function planOf(saved: string, text: string, renames: Renames, used: KindPayload["used"]): Plan {
  const count = (part: Part, name: string) => (Object.hasOwn(used[part], name) ? used[part][name]! : 0)
  const follow = (["statuses", "fields"] as const).flatMap((part) => {
    const [before, after] = [names(saved, part), names(text, part)]
    return renames[part].filter(({ from, to }) => from !== to && before.includes(from) && !after.includes(from) && after.includes(to) && !before.includes(to))
      .map(({ from, to }) => ({ part, name: from, to, count: count(part, from) }))
  })
  const gone = (part: Part, all: string[]) => all.filter((name) => !names(text, part).includes(name) && !follow.some((f) => f.part === part && f.name === name))
    .map((name) => ({ name, count: count(part, name) })).filter((f) => f.count)
  return { follow, strays: gone("statuses", Object.keys(used.statuses)), dropped: gone("fields", names(saved, "fields")) }
}

/** Whether anything has to be asked before saving. */
export const quiet = (plan: Plan, mentions: KindPayload["mentions"]): boolean =>
  !plan.strays.length && !plan.dropped.length && !plan.follow.some((f) => f.count || mentions[f.name]?.length)

export function movesOf(plan: Plan, chosen: Record<string, string>): { statuses?: Record<string, string>; fields?: Record<string, string> } | undefined {
  const part = (which: Part) => Object.fromEntries([...plan.follow.filter((f) => f.part === which && f.count).map((f) => [f.name, f.to]), ...(which === "statuses" ? plan.strays.map((s) => [s.name, chosen[s.name]!]) : [])])
  const [statuses, fields] = [part("statuses"), part("fields")]
  if (!Object.keys(statuses).length && !Object.keys(fields).length) return
  return { ...(Object.keys(statuses).length ? { statuses } : {}), ...(Object.keys(fields).length ? { fields } : {}) }
}
