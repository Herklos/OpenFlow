// What a rule says, with the names a person knows. Pure.
import type { Rule, SaveRulesBody } from "../../../../../src/flow/web/contract.ts"
import type { FlowDef, HumanNode } from "../../../../../src/flow/types.ts"
import { readConditions, writeConditions, type Value } from "../../forms/conditions.ts"
import type { When } from "../../forms/condition-builder"
import { nodeTitle } from "../../model/node-text.ts"

/** The step by its title; one the flow no longer has keeps its id. */
export function stepLabel(def: FlowDef | undefined, node: string): string {
  const found = def?.nodes.find((n) => n.id === node)
  return nodeTitle(found ?? { id: node })
}

export function choiceLabel(def: FlowDef | undefined, node: string, choice: string): string {
  const found = def?.nodes.find((n) => n.id === node)
  return (found?.type === "human" ? found.options.find((o) => o.id === choice)?.label : undefined) ?? choice
}

export function countText(today: number, max?: number): string {
  const said = today ? `${today} answered today` : "None answered today"
  if (max === undefined) return said
  return today >= max ? `${said}, which is all it may: the rest waits for a person` : `${said}, at most ${max}`
}

type Saved = SaveRulesBody["rules"][number]
/** A rule as the server takes it back. `today` is a count of the page. */
export const savedRule = ({ today, ...rule }: Rule & { today?: number }): Saved => rule

export type RuleDraft = { flow: string; node: string; choose: string; when: When; max: string }

export const asksOf = (def: FlowDef | undefined): HumanNode[] => (def?.nodes ?? []).filter((n): n is HumanNode => n.type === "human")

export const draftOf = (rule: Rule | undefined, values: Value[]): RuleDraft => {
  if (!rule) return { flow: "", node: "", choose: "", when: { conditions: [] }, max: "20" }
  const read = readConditions(rule.when ?? "", values)
  return { flow: rule.flow, node: rule.node, choose: rule.choose, when: read ? { conditions: read } : { expression: rule.when ?? "" }, max: rule.max_per_day === undefined ? "" : String(rule.max_per_day) }
}

export type RuleErrors = { flow?: string; node?: string; choose?: string; max?: string; when?: { at: number; problem: string } }

export function ruleOf(draft: RuleDraft, values: Value[], before?: Rule): { rule?: Saved; errors: RuleErrors } {
  const errors: RuleErrors = {}
  for (const key of ["flow", "node", "choose"] as const) if (!draft[key]) errors[key] = "Choose one"
  const max = draft.max.trim()
  if (max && !/^[1-9]\d*$/.test(max)) errors.max = "Enter a whole number, or leave it empty"
  let when = "expression" in draft.when ? draft.when.expression.trim() : ""
  if ("conditions" in draft.when) {
    const written = writeConditions(draft.when.conditions, values)
    if ("problem" in written) errors.when = written
    else when = written.when
  }
  if (Object.keys(errors).length) return { errors }
  const { name, at, allow_writes } = before ? savedRule(before) : ({} as Partial<Saved>)
  return { errors, rule: { ...(before ? { at, name } : {}), flow: draft.flow, node: draft.node, ...(when ? { when } : {}), choose: draft.choose, ...(max ? { max_per_day: Number(max) } : {}), ...(allow_writes ? { allow_writes } : {}) } }
}

/** The list with one rule in a new place: the first that matches answers, so the order says something. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
