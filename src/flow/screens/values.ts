// Values a screen asked for, one run at a time, as cells with their headings.
import type { Json, ValueColumn } from "../types.ts"
import type { RunSummary, TableCell, ValueHead } from "../web/contract.ts"
import { cut, evaluateSafely, runScope, type Report, type ScreenData } from "./data.ts"

const cell = (value: Json): TableCell => {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value
  return cut(typeof value === "string" ? value : JSON.stringify(value))
}

export const heads = (columns: ValueColumn[]): ValueHead[] => columns.map(({ value: _, ...head }) => head)

/** Undefined when the run cannot be read. `path` names the list of columns in problems. */
export function cells(data: ScreenData, run: RunSummary, columns: ValueColumn[], report: Report, path: string): TableCell[] | undefined {
  const full = data.run(run.id)
  if (!full) return
  const scope = runScope(data, run, full)
  return columns.map((column, i) => cell(evaluateSafely(report, `${path}.${i}.value`, column.value, scope, run.id)))
}
