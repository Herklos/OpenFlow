// `wait` with `for`: a run that goes on when something outside has happened.
import type { Json, WaitCheck, WaitFiles, WaitFor, WaitRecord } from "../types.ts"
import { DURATION } from "../def/auto/timing.ts"
import { checkConnection } from "../def/auto/poll.ts"
import { at, didYouMean, duration, knownKeys, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import { parseWhen } from "../def/functions/dates.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkExpression, checkTemplate } from "../def/refs.ts"
import { loadKinds } from "../records/kinds.ts"
import { unknownFields } from "../records/query.ts"

export const FOR = ["record", "check", "files"] as const
export const WAIT_KEYS = {
  record: ["kind", "id", "when"],
  check: ["connection", "get", "query", "tool", "arguments", "effect", "every", "every_ms", "when"],
  files: ["paths", "when"],
}
/** What `when` reads beside the names of the flow. */
export const SEEN = { record: "record", check: "result", files: "file" } as const
export const EVERY_MS = 60_000

type Parse<T> = (ctx: NodeContext, path: string, reader: Reader, item: boolean) => T

const record: Parse<WaitRecord> = (ctx, path, reader, item) => {
  const { problems } = ctx
  const out: WaitRecord = { kind: reader.string("kind") ?? "" }
  const kinds = loadKinds(ctx.root)
  const found = kinds.find((k) => k.name === out.kind)
  if (!out.kind) problems.error(at(path, "kind"), "is required: a kind of .flows/kinds")
  else if (!found) problems.error(at(path, "kind"), `unknown kind "${out.kind}"${didYouMean(out.kind, kinds.map((k) => k.name))}: it is defined in .flows/kinds/${out.kind}.yaml`)
  const id = reader.string("id") || undefined
  if (id !== undefined) {
    checkTemplate(ctx, at(path, "id"), id, { item })
    out.id = id
  }
  const when = reader.string("when") || undefined
  if (when !== undefined) {
    checkExpression(ctx, at(path, "when"), when, { item, record: true })
    let unknown: string | undefined
    try { unknown = found?.def && unknownFields(when, [found.def]) } catch { /* reported above */ }
    if (unknown) problems.error(at(path, "when"), unknown)
    out.when = when
  } else if (id === undefined) problems.error(path, "needs `when`, such as record.status == 'paid', or `id`")
  return out
}

const check: Parse<WaitCheck> = (ctx, path, reader, item) => {
  const { problems } = ctx
  const every = duration(reader, "every") ?? EVERY_MS
  if (every < 1000) problems.error(at(path, "every"), "must be at least 1s")
  const out: WaitCheck = { every_ms: every, when: reader.string("when") ?? "", ...checkConnection(ctx, path, reader) }
  for (const key of ["arguments", "query", "get"] as const) {
    const sent = reader.get(key)
    if (sent !== undefined) checkTemplate(ctx, at(path, key), sent, { item })
  }
  if (!out.when) problems.error(at(path, "when"), "is required: what the answer says once it is done, such as result.status == 'completed'")
  else checkExpression(ctx, at(path, "when"), out.when, { item, event: "result" })
  return out
}

const files: Parse<WaitFiles> = (ctx, path, reader, item) => {
  const given = reader.get("paths")
  const paths = typeof given === "string" ? [given] : reader.strings("paths") ?? []
  if (!paths.length) ctx.problems.error(at(path, "paths"), "needs a glob or a list of globs, such as inbox/*.eml")
  for (const glob of paths) {
    if (unsafeGlob(glob)) ctx.problems.error(at(path, "paths"), `"${glob}" must be a path inside the project without dot files or ".."`)
    checkTemplate(ctx, at(path, "paths"), glob, { item })
  }
  const when = reader.string("when") || undefined
  if (when === undefined) return { paths }
  checkExpression(ctx, at(path, "when"), when, { item, event: "file" })
  for (const ref of referencesOf(when)) {
    const [root, field] = ref.split(".")
    if (root === "file" && field !== undefined && !["path", "name", "data"].includes(field)) ctx.problems.error(at(path, "when"), `file has no "${field}"; use path, name, data`)
  }
  return { paths, when }
}

const referencesOf = (text: string) => { try { return references(text) } catch { return [] } }

export const unsafeGlob = (glob: string) => !glob || /^[/\\]|^[A-Za-z]:/.test(glob) || glob.split("/").some((part) => part.startsWith("."))

export function waitingFor(ctx: NodeContext, reader: Reader, item: boolean): { for: WaitFor; up_to?: string } {
  const { problems } = ctx
  const path = at(reader.path, "for")
  const raw = reader.get("for")
  const out: { for: WaitFor; up_to?: string } = { for: { files: { paths: [] } } }
  const other = ["duration", "duration_ms", "until"].find((key) => reader.get(key) !== undefined)
  if (other) problems.error(path, `give "${other}" or "for", not both: \`up_to\` says how long to wait for it`)
  const up_to = reader.get("up_to") || undefined
  if (up_to !== undefined) {
    const where = at(reader.path, "up_to")
    if (typeof up_to === "string" && up_to.includes("{{")) checkTemplate(ctx, where, up_to, { item })
    else if (typeof up_to !== "string" || !(DURATION.test(up_to.trim()) || parseWhen(up_to))) problems.error(where, 'must be a duration such as "3d" or "2wd", or a date')
    if (typeof up_to === "string") out.up_to = up_to.trim()
  }
  const kind = isObject(raw) ? FOR.filter((key) => raw[key] !== undefined) : []
  if (!isObject(raw) || kind.length !== 1) {
    problems.error(path, `is a map with one of ${FOR.join(", ")}`)
    return out
  }
  knownKeys(problems, path, raw, [...FOR])
  const [one] = kind
  const inner = raw[one!] as Json
  const where = at(path, one!)
  if (!isObject(inner)) problems.error(where, "must be a map")
  else {
    knownKeys(problems, where, inner, WAIT_KEYS[one!])
    const given = new Reader(problems, where, inner)
    if (one === "record") out.for = { record: record(ctx, where, given, item) }
    else if (one === "check") out.for = { check: check(ctx, where, given, item) }
    else out.for = { files: files(ctx, where, given, item) }
  }
  return out
}

/** `record`, `check` or `files`. */
export const kindOf = (it: WaitFor) => ("record" in it ? "record" : "check" in it ? "check" : "files")
