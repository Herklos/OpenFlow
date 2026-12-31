// How a plan, a result and a comparison look in the terminal.
import type { Plan } from "../../evals/plan.ts"
import { usd } from "../../limits/price.ts"
import type { Comparison } from "../../evals/compare.ts"
import { summarize } from "../../evals/results.ts"
import type { EvalCell, EvalResult } from "../../evals/types.ts"
import { clean, oneLine, span, type Context } from "../common.ts"

/** A sum that leaves calls out says so: an unknown price is not a price of nothing. */
export function price(cost: number, unpriced: number, calls: number): string {
  if (!unpriced) return usd(cost)
  return unpriced >= calls ? "no price known" : `${usd(cost)} + ${unpriced} unpriced`
}

function table(context: Context, rows: string[][]) {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)))
  for (const row of rows) context.out(row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd())
}

export function printPlan(context: Context, plan: Plan, maxCost: number | undefined) {
  const { file, total } = plan
  const prompts = new Set(plan.combos.map((c) => c.promptLabel)).size
  context.out(`${file.name}: ${file.node ? `node ${file.node} of ` : "the whole flow "}${file.flow}`)
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`
  context.out(`  ${count(total.cases, "case")} x ${count(plan.combos.length / prompts, "model")} x ${count(prompts, "prompt")} x ${count(plan.repeat, "repeat")}`)
  table(context, [
    ["  model", "calls", "estimate"],
    ...plan.calls.map((c) => [`  ${c.model ?? `the default model of ${c.adapter}`}`, String(c.calls), price(c.cost ?? 0, c.unpriced, c.calls)]),
  ])
  for (const judge of plan.judges.values()) context.out(`  judge ${judge.name}: ${judge.model}`)
  context.out(`  ${total.calls} calls, estimate ${price(total.cost_usd, total.unpriced_calls, total.calls)} (rough, from catalog prices)`)
  if (maxCost !== undefined) {
    context.out(`  stops before a call that would pass ${usd(maxCost)}${total.unpriced_calls ? "; calls with no price cannot be counted against it" : ""}`)
  }
  for (const note of plan.notes) context.out(`  note: ${clean(note)}`)
}

const rate = (cell: EvalCell) => (cell.passed + cell.failed ? `${cell.passed} of ${cell.passed + cell.failed}` : "none ran")

export function printResult(context: Context, result: EvalResult, file: string) {
  const summary = summarize(result)
  context.out("")
  table(context, [
    ["model", "prompt", "cases passed", "checks", "did not run", "cost", "time"],
    ...summary.cells.map((c) => [c.model, c.prompt, rate(c), `${c.checks_passed}/${c.checks}`, String(c.errors), price(c.cost_usd, c.unpriced_calls, c.calls), span(c.ms)]),
  ])
  const best = summary.cells.filter((c) => c.front)
  const prompts = new Set(summary.cells.map((c) => c.prompt)).size > 1
  if (best.length) context.out(`\nno other is better on both cases passed and cost: ${best.map((c) => (prompts ? `${c.model} / ${c.prompt}` : c.model)).join(", ")}`)
  const spread = summary.cases
  if (spread.length) context.out("\ncases that differ or did not pass:")
  for (const entry of spread) {
    context.out(`  ${oneLine(entry.case)}`)
    for (const cell of entry.cells) {
      const score = `${cell.passed} of ${cell.ran}${cell.errors ? `, ${cell.errors} did not run` : ""}`
      context.out(`    ${cell.model} / ${cell.prompt}: ${score}${cell.why ? `: ${oneLine(cell.why, 160)}` : ""}`)
    }
  }
  context.out("")
  for (const note of result.notes) context.out(`note: ${clean(note)}`)
  if (result.stopped) context.out(`stopped: ${clean(result.stopped)}`)
  context.out(`${result.calls} call${result.calls === 1 ? "" : "s"}, ${price(result.cost_usd, result.unpriced_calls, result.calls)}; kept in ${file}`)
}

export function printComparison(context: Context, before: EvalResult, after: EvalResult, comparison: Comparison) {
  context.out(`before: ${before.at}    after: ${after.at}`)
  for (const note of comparison.notes) context.out(`note: ${clean(note)}`)
  table(context, [
    ["case", "model", "prompt", "before", "after", ""],
    ...comparison.rows.map((r) => [oneLine(r.case, 40), r.model, r.prompt, r.before ?? "-", r.after ?? "-", r.comparable ? "" : `not comparable: ${r.why}`]),
  ])
}
