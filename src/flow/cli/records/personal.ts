// `records due-to-delete`, `records purge`, `records forget` and `records about`.
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { about } from "../../privacy/about.ts"
import { blocked, describeForget, planForget, UNREACHABLE, type Forgotten, type Plan } from "../../privacy/forget.ts"
import { dueToDelete, type Due } from "../../privacy/retention.ts"
import { CliError, clean, oneLine, parse, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { confirm, hasTerminal } from "../packs/show.ts"
import { writeRecord } from "./write.ts"

const SHOWN = 30

const some = <T>(list: T[], line: (item: T) => string) => [...list.slice(0, SHOWN).map((item) => `  ${line(item)}`), ...(list.length > SHOWN ? [`  and ${list.length - SHOWN} more`] : [])]

const matched = (labels: string[]) => `matched: ${labels.join(", ")}`

function show(context: Context, plan: Plan, cancel = false, linked = false) {
  const lines = [`${plan.id}  ${oneLine(plan.title, 80)}  (${plan.kind})`]
  const said = (values: Plan["values"]) => values.map((v) => `${v.label} "${oneLine(v.text, 60)}"`).join(", ")
  lines.push(`searched for: ${said(plan.values.filter((v) => !v.weak))}`)
  const weak = plan.values.filter((v) => v.weak)
  if (weak.length) lines.push(`not enough by itself to empty or clean anything: ${said(weak)}`)
  if (plan.short.length) lines.push(`too short to search for, so look yourself: ${plan.short.join(", ")}`)
  lines.push("", `removed: the record${plan.also ? `, ${plan.also.length} that link${plan.also.length === 1 ? "s" : ""} to it,` : ""} and ${plan.also ? "their" : "its"} history (${plan.history} entr${plan.history === 1 ? "y" : "ies"})`)
  if (plan.also) lines.push(...some(plan.also, (r) => `${r.id}  ${r.kind}  ${oneLine(r.title, 60)}`))
  if (cancel && plan.cancels.length) lines.push("", `cancelled first: ${plan.cancels.length} run(s) not finished`, ...some(plan.cancels, (id) => `${id}  ${plan.runs.find((r) => r.id === id)?.flow ?? "(a run that called one of them)"}`))
  if (plan.runs.length) {
    lines.push(`emptied: ${plan.runs.length} run${plan.runs.length === 1 ? "" : "s"}; inputs, outputs, prompts, logs, files and answers go, the figures stay`)
    lines.push(...some(plan.runs, (r) => `${r.id}  ${r.flow}  ${matched(r.labels)}${r.going ? "  [not finished]" : ""}${r.sent ? "  [sent something outside]" : ""}`))
  }
  if (plan.stores.length) lines.push("removed or cleaned:", ...some(plan.stores, (f) => `${f.path}  ${matched(f.labels)}`))
  if (plan.links.length) lines.push(linked ? "links cleared:" : "these records link to it; the link is cleared and they stay (--linked forgets them too):", ...some(plan.links, (l) => `${l.id} (${l.field})${l.required ? "  required: stays if it is the only one" : ""}`))
  if (plan.cases.length) lines.push("evaluation cases, files in git, removed only if you say so:", ...some(plan.cases, (c) => `${c.path}  ${c.cases.join(", ")}`))
  if (plan.kept.length) lines.push("", "NOT changed, though they mention it; edit or forget these yourself:", ...some(plan.kept, (f) => `${f.path}  ${matched(f.labels)}`))
  if (plan.may.length) lines.push("", "may mention it, left alone:", ...some(plan.may, (f) => `${f.path}  ${matched(f.labels)}`))
  lines.push("", "out of reach of this command:", ...UNREACHABLE.map((u) => `  ${u}`))
  if (plan.tracked) lines.push("  .flows/records is in git here: the old versions stay in its history until you rewrite it")
  for (const line of lines) context.out(clean(line))
}

async function remove(context: Context, root: string, id: string, shown?: string, cases?: boolean, cancel?: boolean, linked?: boolean): Promise<number> {
  const result = await writeRecord(root, { type: "forget", id, ...(shown ? { plan: shown } : {}), ...(cases ? { cases } : {}), ...(cancel ? { cancel } : {}), ...(linked ? { linked } : {}) })
  if (!result) {
    context.out("the running host has not answered yet: check with openflow record " + id)
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  const done = result.data as unknown as Forgotten
  context.out(`forgot ${done.id}: the record${done.also ? ` and ${done.also.join(", ")}` : ""}, ${done.runs.length} run(s) emptied, ${done.stores} other file(s), ${done.links} link(s)`)
  if (done.cases.length) context.out(`removed ${done.cases.length} evaluation case(s): commit the change to .flows/evals/`)
  if (done.left.length) context.out(`still to do by hand: ${done.left.slice(0, SHOWN).join(", ")}${done.left.length > SHOWN ? ` and ${done.left.length - SHOWN} more` : ""}`)
  return 0
}

/** Ids are written in capitals; typing them so is not required. */
const forget: Command = async (context, argv) => {
  const args = parse(argv, { yes: "boolean", cases: "boolean", cancel: "boolean", linked: "boolean" }, 1, 1, USAGE.records)
  const root = projectRoot(context.cwd)
  const cancel = args.flag("cancel")
  const linked = args.flag("linked")
  const plan = describeForget(root, args.args[0]!.toUpperCase(), cancel, linked)
  show(context, plan, cancel, linked)
  const why = plan.blocked
  if (why) throw new CliError(why)
  if (!args.flag("yes") && !hasTerminal()) context.out("nothing was removed: there is no terminal to ask on. Repeat with --yes")
  if (!(await confirm(context, `Forget ${[plan.id, ...(plan.also ?? []).map((r) => r.id)].join(", ")}? This cannot be undone.`, args.flag("yes")))) return 1
  let cases = args.flag("cases")
  if (!cases && plan.cases.length && !args.flag("yes")) cases = await confirm(context, "Also take these evaluation cases out of their files?", false, "the cases stay")
  return remove(context, root, plan.id, plan.plan, cases, cancel, linked)
}

const dueLine = (d: Due) => `${d.id.padEnd(9)} ${d.kind.padEnd(12)} due ${d.due}  ${oneLine(d.title, 60)}`

const due: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 0, USAGE.records)
  const list = dueToDelete(projectRoot(context.cwd), new Date())
  if (args.flag("json")) context.out(JSON.stringify(list, null, 2))
  else if (!list.length) context.out("no record is past the keep_for of its kind")
  else for (const d of list) context.out(dueLine(d))
  return 0
}

const purge: Command = async (context, argv) => {
  const args = parse(argv, { yes: "boolean" }, 0, 0, USAGE.records)
  const root = projectRoot(context.cwd)
  const list = dueToDelete(root, new Date())
  if (!list.length) {
    context.out("no record is past the keep_for of its kind")
    return 0
  }
  const go: string[] = []
  for (const d of list) {
    const plan = planForget(root, d.id)
    show(context, plan)
    context.out("")
    const why = blocked(plan)
    if (why) context.out(`left for now: ${why}`)
    else go.push(d.id)
  }
  if (!go.length) return 1
  if (!args.flag("yes") && !hasTerminal()) context.out("nothing was removed: there is no terminal to ask on. Repeat with --yes")
  if (!(await confirm(context, `Forget ${go.length} record(s): ${go.join(", ")}? This cannot be undone.`, args.flag("yes")))) return 1
  let code = 0
  for (const id of go) {
    // One that is refused now (a run started meanwhile) does not stop the others.
    try { code = Math.max(code, await remove(context, root, id)) } catch (error) {
      context.err(`openflow: ${(error as Error).message}`)
      code = 1
    }
  }
  return code
}

const find: Command = (context, argv) => {
  const args = parse(argv, { out: "string" }, 1, 20, USAGE.records)
  const root = projectRoot(context.cwd)
  let found
  try { found = about(root, args.args.join(" ")) } catch (error) { throw new CliError((error as Error).message) }
  const out = args.text("out")
  if (out !== undefined) writeFileSync(resolve(context.cwd, out), `${JSON.stringify(found, null, 2)}\n`, { mode: 0o600 })
  context.out(`records: ${found.records.length}`)
  for (const line of some(found.records, (r) => `${r.id}  ${r.kind}  ${oneLine(r.title, 60)}`)) context.out(clean(line))
  context.out(`runs: ${found.runs.length}`)
  for (const line of some(found.runs, (r) => `${r.id}  ${r.flow}`)) context.out(line)
  for (const [what, files] of [["knowledge files", found.knowledge], ["evaluation cases and results", found.evals], ["other files", found.files]] as const) {
    context.out(`${what}: ${files.length}`)
    for (const line of some(files, (f) => f)) context.out(clean(line))
  }
  if (out !== undefined) context.out(`written to ${out}: records with their history, and what the runs say. It holds personal data, send it only to the person who asked`)
  else context.out("--out file.json writes it all to a file for the person who asks")
  return 0
}

export const personal: Record<string, Command> = { forget, about: find, "due-to-delete": due, purge }
