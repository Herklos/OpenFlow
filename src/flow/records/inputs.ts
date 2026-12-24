// Inputs and fields that hold the id of a record (`kind`): the kind must exist, and so must the record.
import { at, didYouMean, type Problems } from "../def/check.ts"
import type { InputSpec, Json } from "../types.ts"
import { loadKinds } from "./kinds.ts"
import { linkProblem } from "./links.ts"
import { whereProblem } from "./query.ts"
import { getRecord } from "./store.ts"

type Specs = Record<string, InputSpec>

/** `inputs` are the run inputs a `when` may read: for the inputs themselves, the others. */
export function checkRecordSpecs(problems: Problems, path: string, specs: Specs, root: string, inputs: Specs = specs): void {
  for (const [name, { kind, when }] of Object.entries(specs)) {
    if (kind === undefined) continue
    const where = at(path, name)
    const kinds = loadKinds(root)
    const def = kinds.find((k) => k.name === kind)?.def
    if (!def) problems.error(at(where, "kind"), `unknown kind "${kind}"${didYouMean(kind, kinds.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
    const wrong = when === undefined || !def ? undefined : whereProblem(when, [def], Object.keys(inputs).filter((other) => inputs !== specs || other !== name))
    if (wrong) problems.error(at(where, "when"), wrong)
  }
}

/** The first value that names no record, as `<name>: <why>`. An empty value is not a record and not a mistake. */
export function missingRecord(root: string, specs: Specs, values: Record<string, Json>): { name: string; message: string } | undefined {
  for (const [name, { kind }] of Object.entries(specs)) {
    const value = values[name]
    if (kind === undefined || typeof value !== "string" || value === "") continue
    const message = linkProblem(root, loadKinds(root), kind, value)
    if (message) return { name, message }
  }
}

export function recordTitle(root: string, kind: string | undefined, id: string): string | undefined {
  const def = kind === undefined ? undefined : loadKinds(root).find((k) => k.name === kind)?.def
  if (!def) return
  try { return getRecord(root, def, id)?.record.title } catch { return undefined }
}
