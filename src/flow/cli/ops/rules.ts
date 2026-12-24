// `rules`: the rules of .flows/rules.yaml, what they would answer now, and what they answered.
import { loadFlows } from "../../def/index.ts"
import { foldAll } from "../../run/fold.ts"
import { hydrate } from "../../run/journal.ts"
import { readEvents, readNeeds } from "../../run/read.ts"
import { ruleProblems } from "../../rules/check.ts"
import { judge } from "../../rules/judge.ts"
import { loadRules, RULES_FILE } from "../../rules/load.ts"
import { answeredByRules, countToday, midnight } from "../../rules/log.ts"
import { CliError, formatProblem, oneLine, parse, projectConfig, projectRoot, USAGE, whole, type Command, type Context } from "../common.ts"
import { hostStatus } from "../../host/index.ts"

const EXAMPLE = `- { flow: invoice-intake, node: approve, when: "nodes.read.output.amount < 50", choose: approve, max_per_day: 20 }`

function list(context: Context, root: string, json: boolean): number {
  const { rules, source } = loadRules(root)
  const problems = ruleProblems(root, loadFlows(root, projectConfig(root)))
  if (json) {
    const today = countToday(root, new Date())
    context.out(JSON.stringify({ rules: rules.map((r) => ({ ...r, today: today.get(r.name) ?? 0 })), problems }, null, 2))
    return 0
  }
  for (const p of problems) context.out(formatProblem(RULES_FILE, p))
  if (!rules.length) {
    context.out(source.trim() ? "no rule can be used" : `no rules: write ${RULES_FILE}, a list such as\n  ${EXAMPLE}`)
    return 0
  }
  const today = countToday(root, new Date())
  for (const r of rules) {
    const limit = r.max_per_day === undefined ? `${today.get(r.name) ?? 0} today` : `${today.get(r.name) ?? 0} of ${r.max_per_day} today`
    context.out(`${r.name}: ${r.flow} ${r.node} -> ${r.choose}${r.when === undefined ? "" : `  when ${oneLine(r.when)}`}  (${limit}${r.allow_writes ? ", may write" : ""})`)
  }
  return 0
}

/** Reads the journals as they are and answers nothing. */
function attempt(context: Context, root: string): number {
  const config = projectConfig(root)
  const flows = loadFlows(root, config)
  for (const p of loadRules(root).problems) context.out(formatProblem(RULES_FILE, p))
  const needs = readNeeds(root).filter((n) => n.request.kind === "human")
  if (!needs.length) {
    context.out("no question is waiting, so there is nothing for a rule to answer")
    return 0
  }
  const counts = countToday(root, new Date())
  for (const need of needs) {
    const index = need.index === undefined ? "" : `[${need.index}]`
    context.out(`${need.run}  ${need.flow} ${need.node}${index}: ${oneLine(need.request.prompt, 100)}`)
    const fold = foldAll(readEvents(root, need.run).map((e) => hydrate(root, need.run, e)), need.run)!
    if (fold.paused) {
      context.out("  the run is paused: no rule answers it")
      continue
    }
    const verdicts = judge({ root, flows: () => flows, now: () => new Date() }, fold, need.node, need.index, counts)
    if (!verdicts.length) context.out("  no rule for this question")
    for (const v of verdicts) {
      context.out(`  ${v.rule.name}: ${v.why}`)
      if (v.answers) counts.set(v.rule.name, (counts.get(v.rule.name) ?? 0) + 1)
    }
  }
  context.out(hostStatus(root).running
    ? "nothing was answered by this command; the running host answers what a rule matches"
    : "nothing was answered: rules answer while a host runs (openflow up)")
  return 0
}

function history(context: Context, root: string, days: number | undefined, json: boolean): number {
  const since = days === undefined ? undefined : new Date(Date.parse(midnight(new Date())) - (days - 1) * 86_400_000).toISOString()
  const answers = answeredByRules(root, since)
  if (json) context.out(JSON.stringify({ answers }))
  else if (!answers.length) context.out("no rule has answered anything yet")
  else for (const a of answers) context.out(`${new Date(a.at).toLocaleString("sv-SE")}  ${a.run}  ${a.flow} ${a.node}${a.index === undefined ? "" : `[${a.index}]`} -> ${a.choice}  by ${a.rule}`)
  return 0
}

export const rules: Command = (context, argv) => {
  const args = parse(argv, { days: "string", json: "boolean" }, 0, 1, USAGE.rules)
  const root = projectRoot(context.cwd)
  const [sub] = args.args
  if (sub === undefined) return list(context, root, args.flag("json"))
  if (sub === "try") return attempt(context, root)
  if (sub === "log") return history(context, root, whole(args.text("days"), "--days"), args.flag("json"))
  throw new CliError(`usage: openflow ${USAGE.rules}`)
}
