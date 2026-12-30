// A figures screen in a terminal: the figures, then a bar per group.
import type { Look } from "../types.ts"
import type { ScreenPayload } from "../web/contract.ts"
import { oneLine } from "./common.ts"

type Figures = Extract<ScreenPayload, { type: "figures" }>

const BAR = 30

const number = (value: number) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(value)

export function figureText(value: number | string | null, look: Look): string {
  if (value === null) return "None yet"
  if (typeof value === "string") return value
  if (look.format === "money") {
    try {
      return new Intl.NumberFormat("en-GB", look.unit ? { style: "currency", currency: look.unit } : { minimumFractionDigits: 2 }).format(value)
    } catch {
      return `${number(value)} ${look.unit}`
    }
  }
  if (look.format === "percent") return `${number(value)}%`
  return look.unit ? `${number(value)} ${look.unit}` : number(value)
}

/** An amount for each unit: they are never added together. */
const said = ({ value, look, amounts }: Figures["figures"][number]) => amounts?.map((one) => figureText(one.value, { ...look, unit: one.unit })).join(" and ") ?? figureText(value, look)

const pad = (rows: [string, string][]): string[] => {
  const wide = Math.max(0, ...rows.map(([name]) => name.length))
  return rows.map(([name, rest]) => `${name.padEnd(wide)}  ${rest}`)
}

export function renderFigures(payload: Figures, width: number): string[] {
  if (!payload.total) return [payload.hidden ? `no ${payload.kind.name} matches this screen (${payload.hidden} do not)` : `no ${payload.kind.name} records yet`]
  const out = pad(payload.figures.map((f): [string, string] => [oneLine(f.title, 40), said(f)]))
  const { by, measure, groups } = payload
  if (!by || !measure || !groups) return out
  out.push("", `${measure.title} by ${by.title.toLowerCase()}`)
  const most = Math.max(0, ...groups.map((g) => Math.abs(g.value ?? 0)))
  const names = Math.max(0, ...groups.map((g) => Math.min(30, g.title.length)))
  const texts = groups.map((g) => figureText(g.value, measure.look))
  const room = Math.min(BAR, Math.max(0, width - names - Math.max(0, ...texts.map((t) => t.length)) - 4))
  groups.forEach((group, i) => {
    const size = group.value && most ? Math.max(1, Math.round((Math.abs(group.value) / most) * room)) : 0
    out.push(`${oneLine(group.title, 30).padEnd(names)}  ${"#".repeat(size).padEnd(room)}  ${texts[i]}`)
  })
  for (const { unit, count } of by.others ?? []) out.push(`${count} in ${unit ?? "no unit"} not shown`)
  if (by.earlier) out.push(`${by.earlier} from earlier periods not shown`)
  if (by.undated) out.push(`${by.undated} without a date`)
  return out
}
