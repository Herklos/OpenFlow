// `independent_of`: whether a reviewer's model may judge what the author's models wrote.
import type { AgentNode, FlowsConfig, NodeState } from "../types.ts"
import { makerOf } from "./families.ts"

export type Level = "maker" | "model"

export const levelOf = (node: AgentNode, config: FlowsConfig): Level => node.independent_at_least ?? config.independence ?? "maker"

/** What a gateway or a version adds to a model's name without making it another model. */
const SUFFIXES = [
  /-(latest|preview|exp|thinking|reasoning|non-reasoning|high|low)$/,
  // Dates: 20250929, 2025-09-29, 09-2025, 0709 (month and day), 2512 (year and month), 05-06.
  /-(20\d{6}|20\d\d-\d\d-\d\d|(0[1-9]|1[0-2])-20\d\d|(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])|2[3-9](0[1-9]|1[0-2])|(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))$/,
]
const BEDROCK = /^(?:(?:us|eu|apac|global|jp|au)\.)?(?:anthropic|amazon|meta|mistral|cohere|ai21|deepseek|openai|qwen|google|moonshot|minimax|zai|nvidia|writer)\./
/** The short names the claude command takes: each stands for the newest model of its line. */
const SHORT = /^(sonnet|opus|haiku|fable)$/

/** The model behind `provider/model`, whoever serves it. */
function read(ref: string): { name: string; open: boolean } {
  let name = ref.toLowerCase().replace(/[#@[].*$/, "").replace(/\/+$/, "")
  name = name.slice(name.lastIndexOf("/") + 1)
  // Only the variants of gateways: in `llama3:8b` the part after the colon is another model.
  name = name.replace(/:(free|latest|thinking|extended|nitro|floor|online|beta|exacto)$/, "")
  if (BEDROCK.test(name)) name = name.replace(BEDROCK, "").replace(/-v\d+(:\d+)?$/, "")
  name = name.replace(/(\d)\.(?=\d)/g, "$1-")
  const open = SHORT.test(name) || /[-:/]latest($|[#@[])/i.test(ref)
  for (let last = ""; last !== name; ) {
    last = name
    for (const suffix of SUFFIXES) name = name.replace(suffix, "") || name
  }
  return { name, open }
}

/** Whether `open` (a short name or `-latest`) may stand for `other`. */
function covers(open: string, other: string): boolean {
  if (SHORT.test(open)) return other.split("-").includes(open)
  return other.startsWith(`${open}-`) && /^\d/.test(other.slice(open.length + 1))
}

/** True when the two names are, or may be, one model. When that cannot be told, a review is refused. */
export function sameModel(a: string, b: string): boolean {
  const x = read(a)
  const y = read(b)
  return x.name === y.name || (x.open && covers(x.name, y.name)) || (y.open && covers(y.name, x.name))
}

export type Verdict = {
  refused?: { code: "same_family" | "same_model"; message: string }
  /** Accepted only because the level is `model`. */
  model?: true
}

/** `mine` against one model of the node named `id`. */
export function judge(level: Level, id: string, mine: string | undefined, theirs: string | undefined, config: FlowsConfig): Verdict {
  const known = (m: string | undefined) => (m ? makerOf(m, config) : undefined)
  const a = known(mine)
  const b = known(theirs)
  if (a && b && a !== b && !(level === "model" && sameModel(mine!, theirs!))) return {}
  if (level === "maker") {
    const message = !a || !b ? `cannot tell that ${mine ?? "the default model"} is independent of "${id}" (${theirs ?? "no model"}): family unknown` : `${mine} and "${id}" are both ${a}`
    return { refused: { code: "same_family", message } }
  }
  if (!mine) return { refused: { code: "same_model", message: `cannot tell that the default model is not the model of "${id}" (${theirs ?? "no model"}): name a model for this step` } }
  if (!theirs) return { refused: { code: "same_model", message: `cannot tell which model "${id}" used, so ${mine} cannot be shown to be another one: name a model for "${id}"` } }
  if (sameModel(mine, theirs)) return { refused: { code: "same_model", message: `${mine} and "${id}" (${theirs}) are the same model: a review needs another one` } }
  return { model: true }
}

/**
 * The models a review is held against. At the level `maker` this is the node's last model, and the last of each item of a `for_each`.
 * At `model`, where one maker's models sit side by side, every model that wrote a part of the work.
 */
export function authorsOf(state: NodeState | undefined, level: Level): (string | undefined)[] {
  if (!state) return [undefined]
  if (level === "maker") {
    const items = new Map(state.items && !state.proposals ? state.attempts.filter((a) => a.status === "succeeded" && a.index !== undefined && a.index < state.items!.total).map((a) => [a.index, a.model]) : [])
    return items.size ? [...new Set(items.values())] : [state.model]
  }
  const picked = state.proposals?.filter((p) => p.picked).map((p) => p.model) ?? []
  // A call that gave nothing back, such as a provider that was down, wrote nothing.
  const wrote = picked.length ? picked : state.attempts.filter((a) => a.status === "succeeded" || (a.usage?.output_tokens ?? 0) > 0).map((a) => a.model)
  return wrote.length ? [...new Set(wrote)] : [state.model]
}
