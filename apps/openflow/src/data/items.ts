// The items of a `for_each` step, one row each, read from the journal of the run.
import type { FlowEvent, FlowNode, Json, NodeStatus, RunState } from "../../../../src/flow/types.ts"
import { evaluate } from "../../../../src/flow/def/expr-eval.ts"
import { valueText } from "./format.ts"
import { isObj } from "./shape.ts"

export type ItemRow = { index: number; status: NodeStatus; output?: Json; error?: string }

/** `at` cuts the journal where the replay stands. A step that has ended marks the items it never started as skipped. */
export function itemRows(events: FlowEvent[], node: string, visit: number, total: number, ended: boolean, at: number | null = null): ItemRow[] {
  const rows: ItemRow[] = Array.from({ length: total }, (_, index) => ({ index, status: "pending" }))
  const asked = new Set<number>()
  for (const event of events) {
    const data = event.data as { node?: string; visit?: number; index?: number; status?: string; output?: Json; error?: { message?: string }; request?: { kind?: string }; child?: boolean; choice?: string; note?: string; fields?: Json; by?: string; kept?: { visit: number; items: [number, number][] } }
    if (data.node !== node || data.visit !== visit) continue
    if (at !== null && Date.parse(event.ts) > at) break
    if (event.type === "node_started" && data.kept) {
      // A retry keeps the items that had finished: they stand as they were.
      const before = itemRows(events, node, data.kept.visit, Math.max(0, ...data.kept.items.map(([, from]) => from + 1)), false)
      for (const [to, from] of data.kept.items) if (rows[to] && before[from]) rows[to] = { ...before[from], index: to }
    }
    const row = rows[data.index ?? -1]
    if (!row) continue
    const set = (status: NodeStatus, output?: Json, error?: string) => Object.assign(row, { status, output, error })
    if (event.type === "attempt_started") set("running")
    else if (event.type === "attempt_finished") set(data.status === "succeeded" ? "succeeded" : "failed", data.output, data.error?.message)
    else if (event.type === "node_interrupted") set("interrupted")
    else if (event.type === "node_waiting") {
      if (data.request?.kind === "human") asked.add(row.index)
      set(data.request || data.child === true ? "waiting" : "running")
    } else if (event.type === "node_decided") {
      if (asked.has(row.index)) set("succeeded", { choice: data.choice ?? "", note: data.note ?? "", fields: data.fields ?? {}, by: data.by ?? "" })
      else if (data.choice === "rerun") set("running")
      else if (data.choice === "skip") set("succeeded", null)
      else set("failed", null, data.note || "Failed by a person after an interruption")
    }
  }
  if (ended) for (const row of rows) if (row.status === "pending") row.status = "skipped"
  return rows
}

const ORDER: NodeStatus[] = ["failed", "waiting", "interrupted", "running"]

/** What needs a look comes first; the rest keep their number order. */
export function itemOrder(rows: ItemRow[]): ItemRow[] {
  const rank = (row: ItemRow) => (ORDER.indexOf(row.status) + 1 || ORDER.length + 1)
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.index - b.index)
}

/** Marks of markdown at the start of a line and around words, which say nothing in one line. */
const bare = (line: string) => line.replace(/^(#{1,6}|>|[-*+]|\d+[.)]) +/, "").replace(/\*\*|__|`/g, "")

/** What each item stands for, from the list the step ran over. Empty when the list can't be worked out from the run. */
export function itemNames(run: Pick<RunState, "inputs" | "nodes" | "id" | "flow">, node: FlowNode): string[] {
  if (!node.for_each) return []
  const nodes = Object.fromEntries(Object.values(run.nodes).map((n) => [n.id, { output: n.output ?? null, status: n.status, error: null, visit: n.visit, worktree: null }]))
  try {
    const items = evaluate(node.for_each.items, { inputs: run.inputs, nodes, run: { id: run.id, flow: run.flow } })
    return Array.isArray(items) ? items.map((item) => (typeof item === "string" ? valueText(bare(item.trim().split("\n", 1)[0]!)) : valueText(item))) : []
  } catch { return [] }
}

/** One line of what an item came to. */
export function itemLine(row: ItemRow): string {
  if (row.error) return row.error.split("\n", 1)[0]!
  let value = row.output
  if (value === undefined) return ""
  if (isObj(value)) value = Object.values(value).find((part) => typeof part === "string" && part.trim()) ?? value
  if (typeof value === "string") return valueText(bare(value.trim().split("\n", 1)[0]!))
  return valueText(value)
}
