// `openflow status` with no run: how the project stands, in one screen.
import { hostStatus } from "../../host/index.ts"
import { listRuns, readNeeds } from "../../run/index.ts"
import { TERMINAL } from "../../run/fold.ts"
import type { RunState } from "../../types.ts"
import { headline, oneLine, span, type Context } from "../common.ts"
import { suspendedNeeds } from "../providers/suspended.ts"
import { refusedNeeds } from "./refused.ts"
import { restartLine, stopNeeds } from "./stopped.ts"
import { afterStop } from "../../down/listed.ts"

const SHOWN = 5

export function projectStatus(context: Context, root: string, json: boolean): number {
  const host = hostStatus(root)
  const runs = listRuns(root).filter((run) => !run.parent)
  const open = runs.filter((run) => !TERMINAL.has(run.status))
  const ended = runs.filter((run) => TERMINAL.has(run.status)).sort((a, b) => (b.ended_at ?? "").localeCompare(a.ended_at ?? ""))
  const needs = readNeeds(root)
  const stopped = suspendedNeeds(root)
  if (json) {
    const brief = ({ id, flow, title, status, created_at, ended_at }: RunState) => ({ id, flow, title, status, created_at, ended_at })
    context.out(JSON.stringify({ host, open: open.map(brief), needs, ended: ended.slice(0, SHOWN).map(brief), total: runs.length, ...afterStop(root) }, null, 2))
    return 0
  }
  const ago = (at?: string) => (at ? `${span(Date.now() - Date.parse(at))} ago` : "")
  const list = (title: string, lines: string[], more: string) => {
    if (!lines.length) return
    context.out(`${title}:`)
    for (const line of lines.slice(0, SHOWN)) context.out(`  ${line}`.trimEnd())
    if (lines.length > SHOWN) context.out(`  and ${lines.length - SHOWN} more: ${more}`)
  }
  context.out(host.running ? `host: running (process ${host.pid})` : `host: not running${open.length ? ", so nothing moves: openflow up starts it" : ""}`)
  const back = restartLine(root)
  if (back) context.out(back)
  const line = (run: RunState, when?: string) => `${run.id}  ${run.status.padEnd(9)}  ${run.flow}  ${[oneLine(run.title ?? "", 60), ago(when)].filter(Boolean).join("  ")}`
  list("needs you", needs.map((need) => `${need.run}  ${need.flow}  ${need.node}: ${headline(need.request.prompt, 100)}`), "openflow needs")
  for (const one of stopped) context.out(one)
  for (const one of refusedNeeds(root).slice(0, SHOWN)) context.out(one)
  for (const one of stopNeeds(root).slice(0, SHOWN)) context.out(one)
  list("open", open.map((run) => line(run, run.created_at)), "openflow runs")
  list("ended last", ended.slice(0, SHOWN).map((run) => line(run, run.ended_at)), "openflow runs")
  if (!runs.length) context.out("no runs yet: openflow list shows the flows")
  else if (needs.length) context.out("next:\n  openflow needs   # the questions, and how to answer them")
  return 0
}
