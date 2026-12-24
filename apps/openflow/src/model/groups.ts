// How lists are cut up: runs by the day they were created, and what Overview shows as running.
import type { RunStatus } from "../../../../src/flow/types.ts"

export function dayLabel(iso: string, now: number): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Undated"
  const start = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
  const days = Math.round((start(new Date(now)) - start(date)) / 86_400_000)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  const year = date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const }
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...year })
}

/** Consecutive runs of one day under one heading; the list arrives newest first. */
export function byDay<T extends { created_at: string }>(runs: T[], now: number): { day: string; runs: T[] }[] {
  const groups: { day: string; runs: T[] }[] = []
  for (const run of runs) {
    const day = dayLabel(run.created_at, now)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.runs.push(run)
    else groups.push({ day, runs: [run] })
  }
  return groups
}

/** Work in motion. Runs that wait for a person are listed with their requests instead. */
export const isMoving = (status: RunStatus): boolean => status === "running" || status === "queued" || status === "paused"

export const clock = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
}

/** Flows are listed by what they are shown as: the title, or the file name without one. */
export const sortByTitle = <T extends { name: string; title?: string }>(flows: T[]): T[] =>
  [...flows].sort((a, b) => (a.title ?? a.name).localeCompare(b.title ?? b.name) || a.name.localeCompare(b.name))
