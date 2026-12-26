// /api/flow/kinds/:name: the file of a kind for its editor, what saving it would break, and saving it.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeRecord } from "../cli/records/write.ts"
import { isObject } from "../def/expr-eval.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import { kindSource, kindUse, type Moves } from "../records/change-kind.ts"
import { draftKinds, KIND_NAME, loadKinds, withKinds } from "../records/kinds.ts"
import { RecordError } from "../records/store.ts"
import type { LoadedKind, Problem } from "../types.ts"
import type { KindPayload, SaveKindPayload, ValidateKindPayload } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"

const SOURCE_MAX = 200_000
const STATUS: Record<string, number> = { conflict: 409, prefix_used: 422, invalid_kind: 422, invalid_fields: 422, unsafe_path: 400, moved_partly: 500 }

function named(name: string): string {
  if (!KIND_NAME.test(name)) throw new HttpError(400, "invalid_name", "A kind name is lower-case letters, digits, - and _, starting with a letter.")
  return name
}

/** Files of flows and domains that name this kind, with the words in them: who a rename has to be told to. */
function readers(root: string, name: string): { name: string; words: Set<string> }[] {
  return ["flows", "domains"].flatMap((folder) => {
    let files: string[]
    try { files = readdirSync(join(root, ".flows", folder)).filter((f) => f.endsWith(".yaml")) } catch { return [] }
    return files.flatMap((file) => {
      let text: string
      try { text = readFileSync(join(root, ".flows", folder, file), "utf8") } catch { return [] }
      const words = new Set(text.match(/[A-Za-z][A-Za-z0-9_-]*/g))
      return words.has(name) ? [{ name: `${folder}/${file}`, words }] : []
    })
  })
}

export function kindPayload(root: string, name: string): KindPayload {
  const source = kindSource(root, named(name))
  const kinds = loadKinds(root)
  const kind = kinds.find((k) => k.name === name)
  if (source === undefined || !kind) throw new HttpError(404, "unknown_kind", `There is no kind ${name}.`)
  const used = kindUse(root, kinds, name)
  const files = readers(root, name)
  const words = new Set([...Object.keys(kind.def?.fields ?? {}), ...(kind.def?.statuses ?? []).map((s) => s.id)])
  return {
    name, source, hash: kind.hash, problems: kind.problems, used,
    mentions: Object.fromEntries([...words].flatMap((word) => {
      // A dash joins words in a name: `in-house` is one, and so is `to_pay`.
      const found = files.filter((f) => f.words.has(word)).map((f) => f.name)
      return found.length ? [[word, found]] : []
    })),
  }
}

const failed = (problems: Problem[]) => problems.filter((p) => p.severity === "error")

/** Errors this text would bring to flows, domains and other kinds: warnings here, since they are fixed elsewhere. */
function elsewhere(root: string, name: string, kinds: LoadedKind[]): Problem[] {
  const { config } = loadConfig(root)
  const all = () => {
    const flows = loadFlows(root, config)
    return [...flows.map((f) => ({ of: `flow "${f.name}"`, problems: failed(f.problems) })), ...loadDomains(root, flows).map((d) => ({ of: `domain "${d.name}"`, problems: failed(d.problems) }))]
  }
  const others = (list: LoadedKind[]) => list.filter((k) => k.name !== name).map((k) => ({ of: `kind "${k.name}"`, problems: failed(k.problems) }))
  const had = new Set([...all(), ...others(loadKinds(root))].flatMap(({ of, problems }) => problems.map((p) => `${of}\0${p.path}\0${p.message}`)))
  return [...withKinds(root, kinds, all), ...others(kinds)].flatMap(({ of, problems }) =>
    problems.filter((p) => !had.has(`${of}\0${p.path}\0${p.message}`)).map((p): Problem => ({ path: "", message: `${of} would not be valid: ${p.path}: ${p.message}`, severity: "warning" })))
}

function draft(root: string, name: string, source: unknown): { source: string; problems: Problem[]; valid: boolean } {
  if (typeof source !== "string" || source.length > SOURCE_MAX) throw new HttpError(400, "invalid_body", "`source` must be a string of at most 200,000 characters.")
  const kinds = draftKinds(root, { name, source })
  const kind = kinds.find((k) => k.name === name)!
  // A broken draft breaks whatever names it: that is said once, by its own errors.
  return { source, valid: Boolean(kind.def), problems: [...kind.problems, ...(kind.def ? elsewhere(root, name, kinds) : [])] }
}

export const validateKind = (root: string, name: string, body: Record<string, unknown>): Reply =>
  ok({ problems: draft(root, named(name), body.source).problems } satisfies ValidateKindPayload)

function movesOf(value: unknown): Moves | undefined {
  if (value === undefined) return
  const map = (part: unknown) => part === undefined || (isObject(part) && Object.values(part).every((to) => typeof to === "string"))
  if (!isObject(value) || Object.keys(value).some((k) => k !== "statuses" && k !== "fields") || !map(value.statuses) || !map(value.fields)) {
    throw new HttpError(400, "invalid_body", "`moves` is {statuses?: {old: new}, fields?: {old: new}}.")
  }
  return value as Moves
}

export async function saveKind(root: string, name: string, body: Record<string, unknown>): Promise<Reply> {
  const { source, problems, valid } = draft(root, named(name), body.source)
  if (body.base_hash !== undefined && typeof body.base_hash !== "string") throw new HttpError(400, "invalid_body", "`base_hash` must be a string.")
  const moves = movesOf(body.moves)
  if (!valid) throw new HttpError(422, "invalid_kind", "The kind has errors and was not saved.", { problems })
  const result = await writeRecord(root, { type: "kind", kind: name, source, ...(body.base_hash === undefined ? {} : { base: body.base_hash }), ...(moves ? { moves } : {}) })
  if (!result) throw new HttpError(503, "busy", "The host did not answer in time. The change is applied when it does.", { next: "Load the kind again in a moment." })
  if (!result.ok) {
    if (result.error === "conflict") throw new HttpError(409, "kind_changed", result.message, { next: "Load the new version, then save again." })
    throw new HttpError(STATUS[result.error] ?? 422, result.error, result.message)
  }
  const done = result.data as { hash: string; changed: number }
  return ok({ hash: done.hash, changed: done.changed, problems } satisfies SaveKindPayload)
}

export function handleKinds(root: string, name: string): Reply {
  try { return ok(kindPayload(root, name)) } catch (error) {
    if (error instanceof RecordError) throw new HttpError(STATUS[error.code] ?? 422, error.code, error.message)
    throw error
  }
}
