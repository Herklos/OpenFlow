// What the record commands share: the kinds, and how a record is printed.
import { didYouMean } from "../../def/check.ts"
import { loadKinds } from "../../records/kinds.ts"
import { problemText, type RecordProblem, type StoredRecord } from "../../records/store.ts"
import type { KindDef, LoadedKind } from "../../types.ts"
import { clean, CliError, oneLine, type Context } from "../common.ts"

/** Kind files with their problems printed, so that a broken one never just disappears. */
export function kindsOf(context: Context, root: string): LoadedKind[] {
  const kinds = loadKinds(root)
  for (const kind of kinds) {
    for (const p of kind.problems) if (p.severity === "error") context.err(clean(problemText({ ...p, file: kind.file, kind: kind.name })))
  }
  return kinds
}

export function defOf(kinds: LoadedKind[], name: string): KindDef {
  const found = kinds.find((k) => k.name === name)
  if (found?.def) return found.def
  if (found) throw new CliError(`kind "${name}" is invalid: openflow validate ${name}`)
  const names = kinds.map((k) => k.name)
  throw new CliError(names.length ? `no kind "${name}"${didYouMean(name, names)}: the kinds are ${names.join(", ")}` : `no kind "${name}": there are none yet, add .flows/kinds/${name}.yaml`)
}

export const valueText = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value))

export const printProblems = (context: Context, problems: RecordProblem[]) => {
  for (const p of problems) context.err(clean(problemText(p)))
}

export function line(record: StoredRecord): string {
  const fields = Object.entries(record.fields).filter(([, v]) => v !== null && v !== "").map(([name, value]) => `${name}=${oneLine(valueText(value), 40)}`)
  return `${record.id.padEnd(9)} ${oneLine(record.status, 20).padEnd(10)} ${oneLine(record.title, 60)}${fields.length ? `  (${oneLine(fields.join(" "), 120)})` : ""}${record.broken ? "  [does not fit its kind]" : ""}`
}

/** A record as `--json` gives it. */
export const plain = ({ source, broken, ...record }: StoredRecord) => ({ ...record, ...(broken ? { broken } : {}) })
