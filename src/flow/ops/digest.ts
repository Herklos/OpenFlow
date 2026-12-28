// What waits, what is late, what failed and what was spent since the last digest. Of a question only its first
// line; no inputs or outputs.
import { headline } from "../cli/common.ts"
import { mask } from "../connect/mask.ts"
import { anyCap, readCaps } from "../limits/caps.ts"
import { concerns } from "../limits/levels.ts"
import { usd } from "../limits/price.ts"
import { spentSince } from "../limits/spent.ts"
import { limitTable, overLine, overRows } from "../limits/table.ts"
import { statSync } from "node:fs"
import { basename, resolve } from "node:path"
import { journalPath } from "../run/journal.ts"
import { dueToDelete } from "../privacy/retention.ts"
import { hiding } from "../privacy/fields.ts"
import { answeredByRules, type Answered } from "../rules/log.ts"
import { listRuns, readEvents, readNeeds, runIds } from "../run/read.ts"
import type { Usage } from "../types.ts"

export type Digest = {
  id: string
  event: "digest"
  at: string
  since: string
  project: string
  waiting: { run: string; flow: string; title?: string; node: string; index?: number; assignee?: string; due?: string; late: boolean; asks: string }[]
  failed: { run: string; flow: string; title?: string; node?: string }[]
  spent: { cost_usd: number; tokens: number }
  /** Levels of the daily caps that will pass their cap by midnight at this rate, or have reached it. */
  over?: { level: "all" | "provider" | "domain" | "flow"; name: string; spent: number; day_cost_usd: number; forecast_usd: number }[]
  /** Records past the `keep_for` of their kind. */
  due_to_delete?: number
  rules: { rule: string; run: string; flow: string; node: string; choice: string }[]
  /** The same in words, to send as it is. */
  text: string
  hint: string
}

const SHOWN = 20

/** Every event that carries a cost: an attempt that ended, one stopped late and one cut off with its host. */
const COSTS = new Set(["attempt_finished", "attempt_spent", "node_interrupted"])

function spending(root: string, since: string, flows: Set<string> | undefined) {
  const total = { cost_usd: 0, tokens: 0 }
  for (const id of runIds(root)) {
    try {
      // A journal not written since then has nothing to add.
      if (statSync(journalPath(root, id)).mtime.toISOString() < since) continue
      const events = readEvents(root, id)
      if (flows && !flows.has(String(events[0]?.data.flow))) continue
      for (const event of events) {
        if (!COSTS.has(event.type) || event.ts < since) continue
        const usage = event.data.usage as Usage | undefined
        total.cost_usd += usage?.cost_usd ?? 0
        total.tokens += (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0)
      }
    } catch { continue }
  }
  // Evaluations have no journal here.
  for (const entry of spentSince(root, since)) if (!flows || entry.flows.some((f) => flows.has(f))) total.cost_usd += entry.cost ?? 0
  return total
}

function capsOver(root: string, now: Date, only: string[] | undefined): NonNullable<Digest["over"]> {
  const caps = readCaps(root)
  if (!anyCap(caps)) return []
  return overRows(limitTable(root, () => now).rows)
    .filter((r) => concerns(caps, { kind: r.level, name: r.name }, only))
    .map(({ level, name, spent, day_cost_usd, forecast_usd }) => ({ level, name, spent, day_cost_usd, forecast_usd }))
}

function words(d: Omit<Digest, "text">): string {
  const where = (w: { flow: string; node?: string; index?: number; run: string; title?: string }) =>
    `${w.title ?? w.flow}${w.node ? `, ${w.node}${w.index === undefined ? "" : `[${w.index}]`}` : ""} (${w.run})`
  const section = <T>(head: string, list: T[], line: (item: T) => string) =>
    list.length ? [head, ...list.slice(0, SHOWN).map((item) => `  ${line(item)}`), ...(list.length > SHOWN ? [`  and ${list.length - SHOWN} more`] : [])] : []
  const late = d.waiting.filter((w) => w.late)
  return [
    `openflow ${d.project}`,
    ...section(`waiting for you: ${d.waiting.length}${late.length ? `, ${late.length} late` : ""}`, [...late, ...d.waiting.filter((w) => !w.late)], (w) => `${w.late ? "LATE " : ""}${where(w)}${w.asks ? `: ${w.asks}` : ""}`),
    ...section(`failed: ${d.failed.length}`, d.failed, where),
    ...section(`answered by rules: ${d.rules.length}`, d.rules, (r) => `${r.rule} chose ${r.choice}: ${where(r)}`),
    ...(d.spent.cost_usd || d.spent.tokens ? [`spent: ${usd(d.spent.cost_usd)}, ${d.spent.tokens} tokens`] : []),
    ...section("daily caps:", d.over ?? [], overLine),
    ...(d.due_to_delete ? [`records past their keep_for: ${d.due_to_delete} (openflow records due-to-delete)`] : []),
    ...(d.waiting.length ? ["openflow needs"] : []),
  ].join("\n")
}

/** Undefined when there is nothing to say. `flows` limits it to those flows. */
export function buildDigest(root: string, since: string, now: Date, only?: string[]): Digest | undefined {
  const flows = only && new Set(only)
  const wanted = (flow: string) => !flows || flows.has(flow)
  const at = now.toISOString()
  const waiting = readNeeds(root).filter((n) => wanted(n.flow)).map((n) => ({ ...n, hidden: hiding(root, n.run) })).map((n) => ({
    run: n.run, flow: n.flow, title: n.title && n.hidden(n.title), node: n.node, index: n.index, assignee: n.request.assignee, due: n.request.due,
    late: !!n.request.due && n.request.due <= at, asks: mask(headline(n.hidden(n.request.prompt), 100)),
  }))
  const failed = listRuns(root)
    .filter((r) => r.status === "failed" && !r.parent && wanted(r.flow) && (r.ended_at ?? "") >= since)
    .map((r) => ({ run: r.id, flow: r.flow, title: r.title && hiding(root, r.id)(r.title), node: r.error?.node }))
  const rules = answeredByRules(root, since).filter((a) => wanted(a.flow)).map(({ rule, run, flow, node, choice }: Answered) => ({ rule, run, flow, node, choice }))
  const spent = spending(root, since, flows)
  const over = capsOver(root, now, only)
  const due = dueToDelete(root, now).length
  if (!waiting.length && !failed.length && !rules.length && !spent.cost_usd && !spent.tokens && !due && !over.length) return
  const body = { id: `d-${at}`, event: "digest" as const, at, since, project: basename(resolve(root)), waiting, failed, spent, rules, ...(over.length ? { over } : {}), ...(due ? { due_to_delete: due } : {}), hint: "openflow needs" }
  return { ...body, text: words(body) }
}
