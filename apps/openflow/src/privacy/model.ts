// What forgetting a record would touch, in words. Pure: names and values are data and only ever shown as text.
import type { KindDef } from "../../../../src/flow/types.ts"
import type { AboutPayload, Due, ForgetPlanPayload } from "../../../../src/flow/web/contract.ts"
import { dateText } from "../data/format.ts"
import { plural } from "../model/format.ts"
import { fieldTitle } from "../records/model/records.ts"

/** Where a store keeps what it holds, said for a person. */
const STORES: [RegExp, string][] = [
  [/^\.flows\/state\/flows\//, "What a flow remembers between runs"],
  [/^\.flows\/state\/knowledge\//, "The search index"],
  [/^\.flows\/state\/service\.log/, "The log of the service"],
  [/^\.flows\/state\/polls\.json$/, "Items already taken from a service"],
  [/^\.flows\/state\/refused\.json$/, "Starts that were refused"],
  [/^\.flows\/(state\/evals|evals\/results)\//, "Results of evaluations"],
  [/^\.flows\/inbox\//, "Actions sent to the host"],
]

/** The stores, once each, with the number of files when there are several. */
export function storeWords(files: { path: string }[]): string[] {
  const count = new Map<string, number>()
  for (const { path } of files) {
    const name = STORES.find(([is]) => is.test(path))?.[1] ?? path
    count.set(name, (count.get(name) ?? 0) + 1)
  }
  return [...count].map(([name, n]) => (n > 1 ? `${name}, ${n} files` : name))
}

/** What goes for good, a line for each kind of place. Runs have lines of their own. */
export function goes(plan: ForgetPlanPayload): string[] {
  return [
    plan.history ? `The record and its history of ${plural(plan.history, "change")}` : "The record",
    ...storeWords(plan.stores),
  ]
}

/** Links that can be cleared, and those that stay because their field may not be empty. */
export const linksOf = (plan: ForgetPlanPayload) => ({ cleared: plan.links.filter((l) => !l.required), stuck: plan.links.filter((l) => l.required) })

/** How the person is found: the names of the fields and their number of values, never the values themselves. */
export function foundBy(plan: ForgetPlanPayload, titleOf: (field: string) => string): string {
  const names = [...new Set(plan.values.filter((v) => !v.weak).map((v) => (v.label === "record id" ? "its id" : v.label === "title" ? "its title" : titleOf(v.label))))]
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? ""
}

/** Why a record is past its time. The words of the server name the field as it is in the file. */
export function whyDue(due: Due, kind?: KindDef): string {
  if (!kind?.keep_for_days) return due.why
  const after = kind.after ?? "updated"
  const from = after === "updated" ? "its last change" : after === "status" ? "it was finished" : fieldTitle(kind, after)
  return `kept ${plural(kind.keep_for_days, "day")} after ${from}, ${dateText(due.since, "date")}`
}

/** A record among files, by its id. */
export const recordOf = (path: string) => /^\.flows\/records\/[^/]+\/([A-Z][A-Z0-9]*-\d+)\.(md|log\.jsonl)$/.exec(path)?.[1]

export const caseCount = (plan: ForgetPlanPayload) => plan.cases.reduce((n, c) => n + c.cases.length, 0)

/** What holds the text beside records and runs, by the kind of place. */
export const otherPlaces = (found: AboutPayload): { title: string; paths: string[] }[] => [
  { title: "What agents look things up in", paths: found.knowledge },
  { title: "Evaluations", paths: found.evals },
  { title: "Other files", paths: found.files },
].filter((place) => place.paths.length)

/** A run among files, by its id. */
export const runOf = (path: string) => /^\.flows\/runs\/(r-[0-9a-f-]+)$/.exec(path)?.[1]

export const nothingAbout = (found: AboutPayload) => !found.records.length && !found.runs.length && !otherPlaces(found).length
