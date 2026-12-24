// What runs wrote, read as pages.
import type { Json, Look, OutputSchema, RunState, Screen } from "../types.ts"
import type { DocumentRef, RunSummary } from "../web/contract.ts"
import { cardRuns, cut, evaluateSafely, runScope, type Report, type ScreenData } from "./data.ts"

const LIST_MAX = 100
/** Every one of them is read whole, so only the newest are looked at. */
const SCAN_MAX = 500
const OPEN_MAX = 1024 * 1024

const text = (value: Json): string => (typeof value === "string" ? value : JSON.stringify(value))

/** Markdown marks are dropped, which is enough for a line in a list. */
const excerpt = (value: Json): string => cut(text(value).slice(0, 4000)
  .replace(/^\s*(```.*|[-=|:\s]+)$/gm, "")
  .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
  .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
  .replace(/\*\*|__|`/g, "")
  .replace(/\s*\|\s*/g, " ")
  .replace(/\s+/g, " "))

/** The look declared in the output schema, when the expression is a plain `nodes.x.output.y` path. */
function schemaLook(run: RunState, expression: string): Look {
  const match = /^\s*nodes\.([a-z][a-z0-9_-]*)\.output((?:\.[A-Za-z0-9_-]+)*)\s*$/.exec(expression)
  const node = match && run.def.nodes.find((n) => n.id === match[1])
  if (!node || (node.type !== "agent" && node.type !== "script")) return {}
  let schema: OutputSchema | undefined = node.output && node.for_each ? { type: "array", items: node.output } : node.output
  for (const key of match![2]!.split(".").filter(Boolean)) {
    schema = schema?.type === "array" && /^\d+$/.test(key) ? schema.items : schema?.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined
  }
  const { title, format, unit } = schema ?? {}
  return Object.fromEntries(Object.entries({ title, format, unit }).filter(([, v]) => v !== undefined))
}

export function documents(data: ScreenData, screen: Screen & { type: "documents" }, scope: ReadonlySet<string>, report: Report, asked?: string) {
  const found: { ref: DocumentRef; summary: RunSummary }[] = []
  const evaluated = (summary: RunSummary) => {
    const run = data.run(summary.id)
    if (!run) return
    const values = runScope(data, summary, run)
    const value = evaluateSafely(report, "value", screen.value, values, summary.id)
    return value === null ? undefined : { run, values, value }
  }
  for (const summary of cardRuns(data, scope).slice(0, SCAN_MAX)) {
    const got = evaluated(summary)
    if (!got) continue
    const name = screen.name === undefined ? null : evaluateSafely(report, "name", screen.name, got.values, summary.id)
    const title = (typeof name === "string" && name.trim()) || typeof name === "number" ? String(name) : summary.title ?? got.run.def.title ?? summary.flow
    const ref = { run: summary.id, flow: summary.flow, title: cut(title), status: summary.status, at: summary.ended_at ?? summary.created_at, excerpt: excerpt(got.value) }
    found.push({ ref, summary })
  }
  found.sort((a, b) => b.ref.at.localeCompare(a.ref.at))
  const chosen = asked === undefined ? found[0] : found.find((d) => d.ref.run === asked)
  if (asked !== undefined && !chosen) report.add("run", "this run has no document on this screen", asked)
  let open: (DocumentRef & { value: Json; look: Look }) | undefined
  const got = chosen && evaluated(chosen.summary)
  if (chosen && got) {
    let value = got.value
    const whole = text(value)
    if (whole.length > OPEN_MAX) {
      value = whole.slice(0, OPEN_MAX)
      report.add("value", "the document is larger than 1 MB and was cut", chosen.ref.run)
    }
    const look = { ...schemaLook(got.run, screen.value), ...(screen.format === undefined ? {} : { format: screen.format }) }
    open = { ...chosen.ref, value, look }
  }
  return { type: "documents" as const, total: found.length, documents: found.slice(0, LIST_MAX).map((d) => d.ref), open }
}
