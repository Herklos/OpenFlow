// Working days and the calendar address: what the page shows of them and what it sends back. Pure.
import type { CalendarSettings } from "../../../../../src/flow/web/contract.ts"
import { clockText } from "../project/config.ts"

export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const
export const DAY_NAMES: Record<string, string> = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" }

export type WeekDraft = { days: string[]; holidays: string[]; limited: boolean; from: string; to: string }

/** Without settings the week is Monday to Friday, all day. */
export function weekOf(calendar: CalendarSettings | null): WeekDraft {
  const [from = "09:00", to = "18:00"] = calendar?.hours?.split("-") ?? []
  return { days: calendar?.days ?? ["mon", "tue", "wed", "thu", "fri"], holidays: [...(calendar?.holidays ?? [])].sort(), limited: Boolean(calendar?.hours), from: clockText(from), to: clockText(to) }
}

export const settingsOf = (draft: WeekDraft): CalendarSettings => ({
  days: DAYS.filter((day) => draft.days.includes(day)), holidays: [...draft.holidays].sort(), hours: draft.limited ? `${draft.from}-${draft.to}` : null,
})

export const sameWeek = (a: WeekDraft, b: WeekDraft) => JSON.stringify(settingsOf(a)) === JSON.stringify(settingsOf(b))

export function weekError(draft: WeekDraft): string {
  if (!draft.days.length) return "Pick at least one working day."
  if (!draft.limited) return ""
  if (!draft.from || !draft.to) return "Enter both times."
  return draft.from >= draft.to ? "The day must end after it starts." : ""
}

/** The week in the reader's order. `start` is 0 for Sunday. */
export const weekFrom = (start: number): string[] => DAYS.map((_, i) => DAYS[(i + start) % 7]!)

/** One key opens the calendar of every domain, so the address of one gives the others. */
export function addressOf(address: string, name: string, origin: string): string {
  const key = new URL(address, origin).searchParams.get("key") ?? ""
  return `${origin}/calendar/${encodeURIComponent(name)}.ics?key=${encodeURIComponent(key)}`
}
