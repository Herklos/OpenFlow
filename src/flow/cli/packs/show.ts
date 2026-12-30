// Printing what a pack brings and would change, and asking.
import { createInterface } from "node:readline/promises"
import type { Pack } from "../../packs/manifest.ts"
import type { Part } from "../../packs/needs.ts"
import type { Changes } from "../../packs/plan.ts"
import { needsOf, risksOf } from "../../packs/summary.ts"
import type { FlowsConfig } from "../../types.ts"
import { clean, CliError, oneLine, type Context } from "../common.ts"

const VERBS = { create: "write   ", replace: "replace ", new: "beside  " }

export function showPack(context: Context, root: string, config: FlowsConfig, pack: Pack) {
  const { name, version, title, description, field } = pack.manifest
  context.out(`${name} ${oneLine(version)}: ${oneLine(title)} (${oneLine(field)})`)
  context.out(`  ${oneLine(description, 400)}`)
  if (pack.commit) context.out(`  commit ${pack.commit}`)
  const needs = needsOf(root, config, pack)
  context.out(needs.length ? "needs:" : "needs: nothing")
  for (const need of needs) context.out(`  ${need.ok ? "ok     " : "MISSING"}  ${need.kind.padEnd(10)} ${need.name}: ${clean(need.note)}`)
  const scripts = [...pack.files.keys()].filter((path) => path.startsWith("scripts/"))
  context.out(scripts.length ? `brings scripts: ${scripts.join(", ")}` : "brings no script")
  for (const risk of risksOf(pack)) context.out(`  ${oneLine(risk, 300)}`)
}

export function showChanges(context: Context, changes: Changes) {
  for (const { path, how } of changes.writes) context.out(`${VERBS[how]}  .flows/${path}`)
  for (const path of changes.deletes) context.out(`delete    .flows/${path}`)
  for (const { path, why } of changes.kept) context.out(`keep      .flows/${path}: ${why}`)
  for (const { path, why } of changes.conflicts) context.out(`CONFLICT  .flows/${path}: ${why}`)
}

/** Everything that each pack brings and would write, those it needs first. */
export function showParts(context: Context, root: string, config: FlowsConfig, parts: Part[]) {
  const needed = parts.slice(0, -1).map((part) => part.pack.manifest.name)
  if (needed.length) context.out(`also adds, as ${parts.at(-1)!.pack.manifest.name} builds on ${needed.length > 1 ? "them" : "it"}: ${needed.join(", ")}`)
  for (const { pack, changes } of parts) {
    showPack(context, root, config, pack)
    showChanges(context, changes)
  }
}

export const hasTerminal = () => !!process.stdin.isTTY && !!process.stdout.isTTY

export async function confirm(context: Context, question: string, yes: boolean, declined = "nothing written"): Promise<boolean> {
  if (yes) return true
  if (!hasTerminal()) throw new CliError("nothing written: there is no terminal to ask on. Read the list above, then add --yes")
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = await terminal.question(`${question} [y/N] `)
    if (/^y(es)?$/i.test(answer.trim())) return true
    context.out(declined)
    return false
  } finally {
    terminal.close()
  }
}
