// The runs of the last $DAYS days that failed, and those that cost far more than their flow usually does. Changes nothing.
// stdout: {findings: [{key, run, flow, what, why}], cut}, the newest first and at most 50. A failure is told once, by the
// run in which it began, and not again by the runs that called it. No model.
import { execFileSync } from "node:child_process"

const cli = process.env.OPENFLOW_CLI
if (!cli) { console.error("the command openflow was not named: start this flow with openflow run or openflow up"); process.exit(1) }
const ask = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args, "--json"], { cwd: process.env.OPENFLOW_ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }))
const since = Date.now() - Number(process.env.DAYS || 7) * 86_400_000
const usual = new Map(ask("list").flows.map((flow) => [flow.name, flow.cost]))
const runs = ask("runs").runs.filter((run) => Date.parse(run.ended_at) >= since)
const failed = runs.filter((run) => run.status === "failed")
const callers = new Set(failed.map((run) => run.parent?.run))
const usd = (amount) => `$${amount.toFixed(2)}`
const findings = []
for (const run of runs) {
  const base = { run: run.id, flow: run.flow }
  if (run.status === "failed" && !callers.has(run.id)) {
    const step = Object.entries(run.steps).filter(([, status]) => status === "failed").map(([id]) => id).join(", ")
    findings.push({ key: `failed ${run.id}`, ...base, what: `failed${step ? ` at ${step}` : ""}`, why: String(run.error?.message ?? "").slice(0, 600) })
  }
  const cost = run.usage_total?.cost_usd ?? 0
  const normal = usual.get(run.flow)
  // A run in twenty is above the 90th percentile and says nothing: only half as much again does.
  if (!run.parent && normal && normal.runs >= 5 && cost > normal.high_usd * 1.5) {
    const often = Object.entries(run.steps).length
    findings.push({ key: `cost ${run.id}`, ...base, what: `cost ${usd(cost)}, where ${usd(normal.median_usd)} is usual and nine of ten stay under ${usd(normal.high_usd)}`, why: `${run.status}, ${often} steps` })
  }
}
console.log(JSON.stringify({ findings: findings.slice(0, 50), cut: findings.length > 50 }))
