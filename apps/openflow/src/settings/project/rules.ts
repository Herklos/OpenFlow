// What a rule says, with the names a person knows. Pure.
import type { FlowDef } from "../../../../../src/flow/types.ts"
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
