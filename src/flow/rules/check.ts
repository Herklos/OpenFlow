// What `validate` says about .flows/rules.yaml.
import { at, didYouMean, locate, Problems } from "../def/check.ts"
import { checkExpression } from "../def/refs.ts"
import { unrendered, checkFields } from "../run/exec/human.ts"
import type { LoadedFlow, Problem } from "../types.ts"
import { callersOf, writeAfter } from "./effects.ts"
import { flowMap } from "./judge.ts"
import { loadRules } from "./load.ts"
import type { Rule } from "./types.ts"

const DEFAULTS = ["approve", "reject"]

/** What the choice of a rule would set going with no person asked, or nothing. */
export function ruleWrites(root: string, flows: LoadedFlow[], rule: Pick<Rule, "flow" | "node" | "choose">): string | undefined {
  const defs = flowMap(flows)
  const def = defs.get(rule.flow)
  const node = def?.nodes.find((n) => n.id === rule.node)
  return def && node?.type === "human" ? writeAfter(root, defs, def, node, rule.choose, callersOf(defs, def.name)) : undefined
}

export function ruleProblems(root: string, flows: LoadedFlow[], loaded = loadRules(root)): Problem[] {
  if (!loaded.rules.length) return loaded.problems
  const problems = new Problems()
  problems.locate = locate(loaded.source)
  const defs = flowMap(flows)
  for (const rule of loaded.rules) {
    const path = String(rule.at)
    const flow = flows.find((f) => f.name === rule.flow)
    if (!flow) {
      problems.error(at(path, "flow"), `no flow "${rule.flow}"${didYouMean(rule.flow, flows.map((f) => f.name))}`)
      continue
    }
    const def = flow.def
    // An invalid flow is reported by itself.
    if (!def) continue
    const node = def.nodes.find((n) => n.id === rule.node)
    const asks = def.nodes.filter((n) => n.type === "human").map((n) => n.id)
    if (node?.type !== "human") {
      problems.error(at(path, "node"), `${node ? `"${rule.node}" is a ${node.type} node: rules answer only human nodes` : `"${rule.flow}" has no node "${rule.node}"`}${asks.length ? ` (it asks at ${asks.join(", ")})` : ""}`)
      continue
    }
    if (rule.when !== undefined) {
      checkExpression({ problems, inputs: def.inputs, nodes: new Set(def.nodes.map((n) => n.id)) }, at(path, "when"), rule.when, { item: !!node.for_each })
    }
    const ids = node.options.length ? node.options.map((o) => o.id) : DEFAULTS
    if (!ids.includes(rule.choose)) {
      problems.error(at(path, "choose"), `"${rule.node}" has no option "${rule.choose}": ${ids.join(", ")}`)
      continue
    }
    const fields = checkFields(unrendered(node.fields), {}, node.options.find((o) => o.id === rule.choose))
    if ("problem" in fields) problems.warn(at(path, "choose"), `${fields.problem}, and a rule fills in only the defaults: it may never answer`)
    const write = writeAfter(root, defs, def, node, rule.choose, callersOf(defs, def.name))
    if (write) {
      problems.warn(at(path, rule.allow_writes ? "allow_writes" : "choose"), rule.allow_writes
        ? `rule ${rule.name} answers with no person asked, and "${rule.choose}" ${write}`
        : `rule ${rule.name} will not answer: "${rule.choose}" ${write}. A person has to choose it, or say "allow_writes: true"`)
    }
  }
  problems.place()
  return [...loaded.problems, ...problems.list]
}
