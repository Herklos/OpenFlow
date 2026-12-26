// What is wrong with records, told once for all the records it is wrong with.
import type { RecordProblemItem } from "../../../../../src/flow/web/contract.ts"
import type { KindDef } from "../../../../../src/flow/types.ts"
import { plainName } from "../../data/format.ts"
import { plural } from "../../model/format.ts"
import { fieldTitle } from "./records.ts"

export type ProblemLine = { text: string; /** The first few it is about. */ ids: string[]; more: number; severity: "error" | "warning" }

const SHOWN = 5

function words(kind: KindDef, problem: RecordProblemItem, count: number): string {
  const name = /^fields\.(.+)$/.exec(problem.path)?.[1]
  const has = `${plural(count, "record")} ${count === 1 ? "has" : "have"}`
  if (name && !Object.hasOwn(kind.fields, name)) return `${has} a value in “${plainName(name)}”, which is not a field of this kind.`
  const field = name ? fieldTitle(kind, name) : plainName(problem.path)
  if (problem.message === "is required and missing" || problem.message === "is missing") return `${has} no “${field}”.`
  return `${has} a problem${problem.path ? ` in “${field}”` : ""}: ${problem.message}`
}

/** Errors first, then what only asks for attention. */
export function problemLines(kind: KindDef, problems: RecordProblemItem[]): ProblemLine[] {
  const groups = new Map<string, RecordProblemItem[]>()
  for (const problem of problems) {
    const key = [problem.severity, problem.path, problem.message].join("\n")
    groups.set(key, [...(groups.get(key) ?? []), problem])
  }
  return [...groups.values()].map((group): ProblemLine => {
    const ids = [...new Set(group.map((p) => p.id ?? p.file))]
    return { text: words(kind, group[0]!, ids.length), ids: ids.slice(0, SHOWN), more: Math.max(0, ids.length - SHOWN), severity: group[0]!.severity }
  }).sort((a, b) => Number(a.severity === "warning") - Number(b.severity === "warning"))
}
