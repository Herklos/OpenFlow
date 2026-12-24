// A page to start a flow from, with the latest runs of it.
import type { Screen } from "../types.ts"
import { card, cardRuns, type Report, type ScreenData } from "./data.ts"

const RECENT_MAX = 10

export function form(data: ScreenData, screen: Screen & { type: "form" }, flow: string, report: Report) {
  const def = data.flows.find((f) => f.name === flow)?.def
  if (!def) report.add("flow", `flow "${flow}" does not load: openflow validate ${flow}`)
  return {
    type: "form" as const, flow, flow_title: def?.title, description: def?.description, intro: screen.intro, submit: screen.submit,
    inputs: def?.inputs ?? {},
    recent: cardRuns(data, new Set([flow])).slice(0, RECENT_MAX).map((run) => card(data, run)),
  }
}
