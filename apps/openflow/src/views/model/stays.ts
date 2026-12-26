// Entries that last from one day to another: bars across the days of a week, and rows of a list of days.
import { monthOf, shiftDay, shiftMonth } from "./calendar.ts"

export type Stay<E> = { entry: E; key: string; from: string; to: string }
/** A stay in one week: from which column, over how many days, and whether it goes on before or after. */
export type Bar<E> = Stay<E> & { column: number; span: number; lane: number; before: boolean; after: boolean }

/** First day first, the longest first among those, so that the order is the same in every week. */
export const inOrder = <E>(a: Stay<E>, b: Stay<E>) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to) || a.key.localeCompare(b.key)

export const covers = (stay: { from: string; to: string }, day: string) => stay.from <= day && day <= stay.to

/** Each bar takes the first lane that is free on all its days. */
export function weekBars<E>(week: string[], stays: Stay<E>[]): Bar<E>[] {
  const first = week[0]!
  const last = week.at(-1)!
  /** The last column that a lane is taken up to. */
  const taken: number[] = []
  return stays.filter((s) => s.from <= last && s.to >= first).sort(inOrder).map((stay) => {
    const column = Math.max(0, week.indexOf(stay.from))
    const end = stay.to > last ? week.length - 1 : week.indexOf(stay.to)
    const free = taken.findIndex((until) => until < column)
    const lane = free < 0 ? taken.length : free
    taken[lane] = end
    return { ...stay, column, span: end - column + 1, lane, before: stay.from < first, after: stay.to > last }
  })
}

/** Where a list of days shows each stay of a month: on its first day, or on the first day of the list when it began before. */
export function stayDays<E>(stays: Stay<E>[], month: string, start = `${month}-01`): Map<string, Stay<E>[]> {
  const out = new Map<string, Stay<E>[]>()
  const last = shiftDay(`${shiftMonth(month, 1)}-01`, -1)
  for (const stay of [...stays].sort(inOrder)) {
    if (stay.from > last || stay.to < `${month}-01`) continue
    // One that ended before the list starts keeps its own day, for a list that looks back.
    const day = stay.to < start ? (monthOf(stay.from) === month ? stay.from : `${month}-01`) : stay.from < start ? start : stay.from
    const list = out.get(day)
    if (list) list.push(stay); else out.set(day, [stay])
  }
  return out
}
