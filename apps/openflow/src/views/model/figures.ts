// What a figures screen says, as the figures and bars draw it.
import type { Look } from "../../../../../src/flow/types.ts"
import type { ScreenPayload } from "../../../../../src/flow/web/contract.ts"
import { valueText } from "../../data/format.ts"
import type { Cell } from "../../data/sheet.ts"
import type { Column, Row } from "../../blocks/bars.tsx"
import type { FigureItem } from "../../blocks/figures.tsx"

export type Figures = Extract<ScreenPayload, { type: "figures" }>
type Group = NonNullable<Figures["groups"]>[number]

/** Up to this many periods each bar says its value above it. */
const LABELLED = 8

/** Money without cents when there are none: a headline is read, not reconciled. */
export function figureText(value: number | string | null, look: Look): string {
  if (value === null) return "None yet"
  if (typeof value === "number" && look.format === "money" && Number.isInteger(value)) return valueText(value, look).replace(/\.00(?!\d)/, "")
  return valueText(value, look)
}

/** Short enough to stand above a narrow bar. */
function shortText(value: number | null, look: Look): string {
  if (value === null) return ""
  if (Math.abs(value) < 10_000) return figureText(value, look)
  const code = look.format === "money" ? look.unit : undefined
  try {
    return new Intl.NumberFormat("en-GB", { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1, ...(code ? { style: "currency", currency: code } : {}) }).format(value)
  } catch {
    return figureText(value, look)
  }
}

export const figureItems = (screen: Figures): FigureItem[] =>
  screen.figures.map((f) => ({ name: f.title, value: f.amounts?.map((one) => figureText(one.value, { ...f.look, unit: one.unit })).join(" and ") ?? figureText(f.value, f.look) }))

const records = (n: number) => `${n} ${n === 1 ? "record" : "records"}`

export function chartTitle(screen: Figures): string {
  if (!screen.by || !screen.measure) return ""
  // The title of a date field is often a verb, "Arrives" or "Due", which "by month of" does not take.
  return `${screen.measure.title} by ${screen.by.every ? `${screen.by.every} (${screen.by.title})` : screen.by.title.toLowerCase()}`
}

/** The groups of the chart as rows, with the values as numbers. */
export const figureSheet = (screen: Figures): Cell[][] =>
  [[screen.by?.title ?? "", screen.measure?.title ?? ""], ...(screen.groups ?? []).map((g): Cell[] => [g.title, g.value])]

const counted = (screen: Figures) => screen.measure?.title === "Count"
const largest = (groups: Group[]) => Math.max(0, ...groups.map((g) => Math.abs(g.value ?? 0)))

/** The records a bar stands for, with words for what was picked. */
export const groupHref = (screen: Figures, group: Group): string =>
  `/records?${new URLSearchParams({ kind: screen.kind.name, view: "table", only: group.where ?? "", picked: `${screen.title}, ${group.title}` })}`

export function rows(screen: Figures): Row[] {
  const groups = screen.groups ?? []
  const most = largest(groups)
  return groups.map((g) => ({
    id: g.id, name: g.title, value: figureText(g.value, screen.measure!.look),
    ...(g.where ? { href: groupHref(screen, g) } : {}),
    share: most ? Math.abs(g.value ?? 0) / most : 0, ...((g.value ?? 0) < 0 ? { negative: true } : {}),
  }))
}

export function columns(screen: Figures): { columns: Column[]; top: string | undefined } {
  const groups = screen.groups ?? []
  const most = largest(groups)
  const look = screen.measure!.look
  const few = groups.length <= LABELLED
  return {
    top: few || !most ? undefined : shortText(most, look),
    columns: groups.map((g) => ({
      id: g.id, name: g.title,
      detail: counted(screen) ? records(g.count) : `${figureText(g.value, look)}, ${records(g.count)}`,
      parts: [{ share: most ? Math.abs(g.value ?? 0) / most : 0, className: (g.value ?? 0) < 0 ? "ink negative" : "ink" }],
      ...(few ? { label: shortText(g.value, look) } : {}),
    })),
  }
}

/** What the bars leave out. */
export function leftOut(screen: Figures): string[] {
  const { earlier, undated, others = [] } = screen.by ?? {}
  return [
    ...others.map(({ unit, count }) => `${records(count)} in ${unit ?? "no unit"} ${count === 1 ? "is" : "are"} not in the bars.`),
    earlier ? `${records(earlier)} from earlier periods ${earlier === 1 ? "is" : "are"} not shown.` : "",
    undated ? `${records(undated)} without a date ${undated === 1 ? "is" : "are"} not in the bars.` : "",
  ].filter(Boolean)
}
