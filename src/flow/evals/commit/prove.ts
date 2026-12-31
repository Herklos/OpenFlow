// Before money is spent: a case that starts from an old commit is worth something only when its command
// fails there, with the hidden files put in. No model is needed for that.
import { sandboxUsable } from "../../../sandbox.ts"
import { sandboxAdvice } from "../../run/exec/script.ts"
import { hashOf } from "../file.ts"
import { EvalError, type Plan } from "../plan.ts"
import type { RunCheck } from "../types.ts"
import { runCommand, type Ran } from "./command.ts"
import { startSpace } from "./tree.ts"

/** What was shown to hold in this process: the plan, the page and the run ask in turn. */
const proven = new Set<string>()

export const runChecks = (checks: Plan["file"]["cases"][number]["checks"]): RunCheck[] =>
  checks.filter((c): c is RunCheck => typeof c !== "string" && "run" in c)

export async function prove(plan: Plan): Promise<void> {
  const { root: project, config, file } = plan
  if (file.cases.some((c) => runChecks(c.checks).length) && !sandboxUsable(process.platform, { network: "deny" })) {
    throw new EvalError(`a \`run\` check needs a sandbox: ${sandboxAdvice()}`)
  }
  for (const test of file.cases) {
    const checks = runChecks(test.checks)
    if (test.at === undefined || !checks.length) continue
    const key = hashOf([project, plan.hashes.cases[test.name], config.sandbox, config.base_branch])
    if (proven.has(key)) continue
    const space = startSpace(project, config.base_branch ?? "main", test)
    const ran: Ran[] = []
    try {
      for (const check of checks) ran.push(await runCommand({ project, config, root: space.root, folder: space.root, check }))
    } finally {
      space.remove()
    }
    const name = `the case "${test.name}"`
    // 126 and 127: the shell found no command to ask. That, like a hang, is no failing test.
    const unanswered = (r: Ran) => !r.ok && (r.broken || r.code === undefined || r.code === 126 || r.code === 127)
    const stuck = ran.find(unanswered)
    if (!ran.some((r) => !r.ok && !unanswered(r))) {
      if (stuck) throw new EvalError(`${name} cannot be shown to prove anything: on the starting files the command did not run to a result: ${stuck.why}`)
      throw new EvalError(`${name} proves nothing: ${checks.map((c) => `\`${c.run}\``).join(" and ")} already passes on the starting files with the hidden tests put in`)
    }
    proven.add(key)
  }
}
