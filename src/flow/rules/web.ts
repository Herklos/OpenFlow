// What `openflow rules` and `rules log` know, for the command and the page.
import { loadConfig, loadFlows } from "../def/index.ts"
import type { FlowsConfig } from "../types.ts"
import { ruleProblems } from "./check.ts"
import { loadRules } from "./load.ts"
import { rulesBase } from "./save.ts"
import { answeredByRules, countToday, midnight } from "./log.ts"

export function ruleList(root: string, config: FlowsConfig) {
  const { rules } = loadRules(root)
  const today = countToday(root, new Date())
  return { rules: rules.map((r) => ({ ...r, today: today.get(r.name) ?? 0 })), problems: ruleProblems(root, loadFlows(root, config)) }
}

/** Oldest first; `days` counts today as the first, as `rules log --days` does. */
export function ruleAnswers(root: string, days?: number) {
  const since = days === undefined ? undefined : new Date(Date.parse(midnight(new Date())) - (days - 1) * 86_400_000).toISOString()
  return answeredByRules(root, since)
}

export const rulesPayload = (root: string, days?: number) => ({ base: rulesBase(root), ...ruleList(root, loadConfig(root).config), answers: ruleAnswers(root, days) })
