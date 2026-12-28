// Inputs and fields that hold the id of a record (`kind`): the kind must exist, and so must the record.
import { at, didYouMean, type Problems } from "../def/check.ts"
import type { InputSpec, Json } from "../types.ts"
import { loadKinds } from "./kinds.ts"
import { linkProblem } from "./links.ts"
import { offered, whereProblem } from "./query.ts"
import { getRecord } from "./store.ts"

type Specs = Record<string, InputSpec>

/** `inputs` are the run inputs a `when` may read: for the inputs themselves, the others. */
export function checkRecordSpecs(problems: Problems, path: string, specs: Specs, root: string, inputs: Specs = specs): void {
  for (const [name, { kind, when }] of Object.entries(specs)) {
    if (kind === undefined) continue
    const where = at(path, name)
    const kinds = loadKinds(root)
    const found = kinds.find((k) => k.name === kind)
    const def = found?.def
    if (!found) problems.error(at(where, "kind"), `unknown kind "${kind}"${didYouMean(kind, kinds.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
    else if (!def) problems.error(at(where, "kind"), `kind "${kind}" is invalid: see openflow validate`)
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

/**
 * The first value that the `when` of its field leaves out, for what a person starts or answers. `inputs` are those of
 * the run, which `when` may read.
 */
export function notOffered(root: string, specs: Specs, values: Record<string, Json>, inputs: Record<string, Json> = values): { name: string; message: string } | undefined {
  for (const [name, { kind, when }] of Object.entries(specs)) {
    const value = values[name]
    if (kind === undefined || when === undefined || typeof value !== "string" || value === "") continue
    const def = loadKinds(root).find((k) => k.name === kind)?.def
    let record: ReturnType<typeof getRecord>
    try { record = def && getRecord(root, def, value) } catch { continue }
    // What is not there is `missingRecord`'s to say.
    if (!record || offered(when, record.record, inputs)) continue
    return { name, message: `${value} (status ${record.record.status}) is not one to choose here: only a ${kind} where ${when}` }
  }
}

export function recordTitle(root: string, kind: string | undefined, id: string): string | undefined {
  const def = kind === undefined ? undefined : loadKinds(root).find((k) => k.name === kind)?.def
  if (!def) return
  try { return getRecord(root, def, id)?.record.title } catch { return undefined }
}
