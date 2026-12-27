// `records merge`, `records duplicates` and `records duplicates --ignore`.
import { duplicates, ignoredPairs } from "../../records/merge/duplicates.ts"
import { keepApart } from "../../records/merge/people.ts"
import { differs, planMerge, type MergePlanPayload, type MergeRow } from "../../records/merge/plan.ts"
import type { Merged } from "../../records/merge/apply.ts"
import { clean, CliError, oneLine, parse, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { confirm } from "../packs/show.ts"
import { kindsOf, valueText } from "./common.ts"
import { writeRecord } from "./write.ts"

const said = (value: MergeRow["stays"]) => (value === null || value === "" ? "-" : oneLine(valueText(value), 50))

function show(context: Context, plan: MergePlanPayload) {
  const lines = [`merge ${plan.gone.id} "${oneLine(plan.gone.title, 60)}" into ${plan.keep.id} "${oneLine(plan.keep.title, 60)}"  (${plan.kind})`, ""]
  lines.push(`field: ${plan.keep.id} | ${plan.gone.id} -> what stays`)
  // A title taken from a field would be said twice.
  const twice = (row: MergeRow) => row.name === "title" && plan.fields.some((o) => o !== row && said(o.keep) === said(row.keep) && said(o.gone) === said(row.gone))
  for (const row of plan.fields.filter((r) => !twice(r))) {
    const note = row.from === "gone" ? `  (filled from ${plan.gone.id})` : differs(row) ? `  (the one of ${plan.gone.id} is not kept)` : ""
    lines.push(`  ${row.name}: ${said(row.keep)} | ${said(row.gone)} -> ${said(row.stays)}${note}`)
  }
  lines.push("", plan.links.length ? "links turned to the kept record:" : "no record links to the one that goes")
  for (const link of plan.links) lines.push(`  ${link.id} (${link.field})`)
  lines.push("", `${plan.history} entr${plan.history === 1 ? "y" : "ies"} of history move over, and ${plan.gone.id} leads to ${plan.keep.id} from then on`)
  for (const line of lines) context.out(clean(line))
}

/** Ids are written in capitals; typing them so is not required. */
const merge: Command = async (context, argv) => {
  const args = parse(argv, { yes: "boolean" }, 2, 2, USAGE.records)
  const root = projectRoot(context.cwd)
  const [keep, gone] = args.args.map((id) => id.toUpperCase()) as [string, string]
  const plan = planMerge(root, keep, gone)
  show(context, plan)
  if (!(await confirm(context, `Merge ${gone} into ${keep}? This cannot be undone.`, args.flag("yes"), "nothing was merged"))) return 1
  const result = await writeRecord(root, { type: "merge", keep, gone, plan: plan.plan })
  if (!result) {
    context.out(`the running host has not answered yet: check with openflow record ${gone}`)
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  const done = result.data as unknown as Merged
  context.out(`merged ${gone} into ${keep}: ${done.links} link(s) turned`)
  for (const line of done.left) context.out(clean(`still to do by hand: ${line}`))
  return done.left.length ? 1 : 0
}

const find: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean", ignore: "boolean" }, 0, 2, USAGE.records)
  const root = projectRoot(context.cwd)
  if (args.flag("ignore")) {
    if (args.args.length !== 2) throw new CliError("say which two are not the same: openflow records duplicates --ignore CON-1 CON-4")
    const [a, b] = args.args.map((id) => id.toUpperCase()) as [string, string]
    const told = keepApart(root, a, b, new Date(), "owner")
    context.out(told.ignored ? `${told.keep} and ${told.gone} are not the same: they are not listed again unless one of them changes` : `${a} and ${b} are one record already (${told.keep})`)
    return 0
  }
  if (args.args.length > 1) throw new CliError(`usage: openflow ${USAGE.records}`)
  const found = duplicates(root, kindsOf(context, root), args.args[0])
  if (args.flag("json")) context.out(JSON.stringify(found, null, 2))
  else if (!found.length) context.out(args.args[0] ? "no two records have the same email, phone or name" : "no two records of a kind with a `name` field have the same email, phone or name (give a kind to search another)")
  else {
    for (const one of found) context.out(clean(`${one.keep.id}  ${oneLine(one.keep.title, 40)}  =  ${one.gone.id}  ${oneLine(one.gone.title, 40)}  (same ${one.same.join(", ")})`))
    context.out("look at each pair, then: openflow records merge <keep> <gone>, or openflow records duplicates --ignore <a> <b> when they are two")
  }
  const apart = args.flag("json") ? 0 : ignoredPairs(root, kindsOf(context, root), args.args[0]).length
  if (apart) context.out(`${apart} pair${apart === 1 ? "" : "s"} said to be two ${apart === 1 ? "is" : "are"} left out`)
  return 0
}

export const merging: Record<string, Command> = { merge, duplicates: find }
