// Whether a rule would answer a waiting question, and why not. The host and `rules try` read the same verdict.
import { evaluate } from "../def/expr-eval.ts"
import { checkFields } from "../run/exec/human.ts"
import { unitKey, type Fold } from "../run/fold.ts"
import { readRun } from "../run/read.ts"
import { scopeOf } from "../run/scope.ts"
import type { FlowDef, HumanNode, LoadedFlow, RunState } from "../types.ts"
import { writeAfter, type Caller } from "./effects.ts"
import type { Answerer } from "./answer.ts"
import { countToday, midnight } from "./log.ts"
import { loadRules, type Rule } from "./load.ts"

export type Verdict = { rule: Rule; answers: boolean; why: string; /** The expression or the engine refused: worth a line in the log. */ broken?: boolean }

export type JudgeOptions = { root: string; flows: () => LoadedFlow[]; now: () => Date }

export const flowMap = (flows: LoadedFlow[]) => new Map(flows.flatMap((f): [string, FlowDef][] => (f.def ? [[f.name, f.def]] : [])))

export function callers(root: string, fold: { run: Pick<RunState, "parent"> }): Caller[] {
  const found: Caller[] = []
  for (let parent = fold.run.parent; parent; ) {
    const run = readRun(root, parent.run)
    if (!run) break
    found.push({ def: run.def, node: parent.node })
    parent = run.parent
  }
  return found
}

/** One verdict per rule of this question, in the order of the file, up to the first that answers. `counts` are today's answers by rule. */
export function judge(options: JudgeOptions, fold: Fold, node: string, index?: number, counts?: Map<string, number>): Verdict[] {
  const { root } = options
  const rules = loadRules(root).rules.filter((r) => r.flow === fold.run.flow && r.node === node)
  if (!rules.length) return []
  const request = fold.nodes[node]!.units[unitKey(index)]?.request
  const def = fold.run.def.nodes.find((n) => n.id === node)
  const verdicts: Verdict[] = []
  for (const rule of rules) {
    const say = (why: string, broken = false) => void verdicts.push({ rule, answers: false, why, ...(broken ? { broken } : {}) })
    if (!request || request.kind !== "human" || def?.type !== "human") {
      say("rules answer only the questions of a human node")
      continue
    }
    if (rule.when !== undefined) {
      let holds: boolean
      try { holds = !!evaluate(rule.when, scopeOf(fold, node, index)) } catch (e) {
        say(`\`when\` failed: ${(e as Error).message}`, true)
        continue
      }
      if (!holds) { say("`when` is false"); continue }
    }
    const option = request.options.find((o) => o.id === rule.choose)
    if (!option) { say(`"${rule.choose}" is not offered (${request.options.map((o) => o.id).join(", ")})`, true); continue }
    const checked = checkFields(request.fields, {}, option)
    if ("problem" in checked) { say(`${checked.problem}, and a rule fills in only the defaults`, true); continue }
    if (rule.max_per_day !== undefined && ((counts ?? countToday(root, options.now())).get(rule.name) ?? 0) >= rule.max_per_day) {
      say(`max_per_day ${rule.max_per_day} is reached for today`)
      continue
    }
    if (!rule.allow_writes) {
      const write = writeAfter(root, flowMap(options.flows()), fold.run.def, def as HumanNode, rule.choose, callers(root, fold))
      if (write) { say(`"${rule.choose}" ${write}: add "allow_writes: true" to let the rule answer`, true); continue }
    }
    verdicts.push({ rule, answers: true, why: `would choose "${rule.choose}"` })
    break
  }
  return verdicts
}

/** For the engine of a host. */
export function answerer(options: JudgeOptions & { log: (line: string) => void }): Answerer {
  // Read from the journals once, and again after an answer: the host asks every second.
  let today: { day: string; counts: Map<string, number> } | undefined
  const counts = () => {
    const day = midnight(options.now())
    if (today?.day !== day) today = { day, counts: countToday(options.root, options.now()) }
    return today.counts
  }
  const reported = new Set<string>()
  const refused = new Set<string>()
  const once = (line: string) => {
    if (!reported.has(line)) options.log(line)
    reported.add(line)
  }
  return (fold: Fold, node: string, index?: number) => {
    const question = `${fold.run.id}/${node}/${fold.run.nodes[node]!.visit}/${unitKey(index)}`
    try {
      const { problems } = loadRules(options.root)
      for (const p of problems) if (p.severity === "error") once(`rules: ${p.message} (.flows/rules.yaml${p.line ? `:${p.line}` : ""}): that rule answers nothing`)
      const limited = loadRules(options.root).rules.some((r) => r.max_per_day !== undefined)
      for (const verdict of judge(options, fold, node, index, limited ? counts() : undefined)) {
        const key = `${question}/${verdict.rule.name}`
        if (verdict.broken) once(`rule ${verdict.rule.name}: ${fold.run.id} ${node}: ${verdict.why}`)
        if (!verdict.answers || refused.has(key)) continue
        today = undefined
        return {
          choice: verdict.rule.choose, rule: verdict.rule.name,
          refused: (why: string) => {
            refused.add(key)
            once(`rule ${verdict.rule.name}: ${fold.run.id} ${node}: ${why}`)
          },
        }
      }
    } catch (e) {
      once(`rules: ${(e as Error).message}`)
    }
  }
}

