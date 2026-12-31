// Checks of a loaded flow that the parser does not make: cron expressions and self-firing git triggers.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cachedCatalog } from "../../catalog/cache.ts"
import { familyWarnings, modelWarnings } from "../../catalog/check.ts"
import { parseCron } from "../../host/cron.ts"
import { peopleFields } from "../../people/may.ts"
import type { LoadedFlow, Problem, ScriptNode } from "../../types.ts"
import { locate } from "../check.ts"
import { loadConfig } from "../config.ts"

/** What the loader found, and cron expressions it does not read into. */
export function problemsOf(root: string, flow: LoadedFlow, source?: string): Problem[] {
  const cron = (flow.def?.triggers ?? []).flatMap((trigger, i): Problem[] => {
    if (trigger.type !== "schedule" || trigger.cron === undefined) return []
    try { parseCron(trigger.cron) } catch (e) {
      const path = `triggers.${i}.cron`
      return [{ path, message: (e as Error).message, severity: "error", ...locate(source ?? readFileSync(join(root, flow.file), "utf8"))(path) }]
    }
    return []
  })
  const config = loadConfig(root).config
  const models = modelWarnings(root, config, flow, cachedCatalog(root), source)
  const { problem } = peopleFields(config.people, flow.def?.inputs ?? {}, {})
  const nobody: Problem[] = problem ? [{ path: `inputs.${problem.name}.default`, message: problem.message, severity: "warning", ...locate(source ?? readFileSync(join(root, flow.file), "utf8"))(`inputs.${problem.name}.default`) }] : []
  return [...flow.problems, ...cron, ...nobody, ...models, ...familyWarnings(root, config, flow, source)]
}

const COMMITS = /\bgit\b[^\n]*?\s(commit|merge|push|rebase|cherry-pick)(\s|$)/

/** Whether a script of the flow, or of a subflow, can move a branch. */
function commits(root: string, flows: LoadedFlow[], name: string, seen = new Set<string>()): boolean {
  if (seen.has(name)) return false
  seen.add(name)
  return (flows.find((f) => f.name === name)?.def?.nodes ?? []).some((node) => {
    if (node.type === "flow") return commits(root, flows, node.flow, seen)
    return node.type === "script" && movesBranch(root, node)
  })
}

/** Whether a script runs a git command that can move a branch. A guess from the text. */
export function movesBranch(root: string, node: ScriptNode): boolean {
  let text = node.run ?? ""
  // `run` may call a script of the project by path.
  const files = [...(node.file ? [node.file] : []), ...[...text.matchAll(/\.flows\/scripts\/([\w./-]+)/g)].map((m) => m[1]!)]
  for (const file of files) {
    try { text += `\n${readFileSync(join(root, ".flows", "scripts", file), "utf8")}` } catch { /* the loader reports it */ }
  }
  return text.split("\n").some((line) => !/^\s*(#|\/\/|echo )/.test(line) && COMMITS.test(line))
}

/** A git trigger without `paths` on a flow that commits sets itself off again. */
export function commitWarnings(root: string, flows: LoadedFlow[], flow: LoadedFlow): Problem[] {
  return (flow.def?.triggers ?? []).flatMap((trigger, i): Problem[] =>
    trigger.type === "git" && !trigger.paths && commits(root, flows, flow.name)
      ? [{ path: `triggers.${i}`, message: "this flow commits, so its own commits set off this trigger again: add `paths`", severity: "warning" }]
      : [])
}
