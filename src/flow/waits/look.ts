// Whether what a `wait` with `for` waits for is there. Nothing is written, and nothing of the flow is run.
import { readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import { ConnectError } from "../connect/error.ts"
import { evaluate, renderTemplate } from "../def/index.ts"
import { truthy } from "../def/expr-eval.ts"
import { decode } from "../files/content.ts"
import { readEml } from "../files/mail/eml.ts"
import { formatOf, isReadDoc } from "../files/parse.ts"
import { read } from "../files/run.ts"
import { ask } from "../host/poll/fetch.ts"
import { listFiles, STABLE_MS } from "../host/triggers/files.ts"
import { loadKinds } from "../records/kinds.ts"
import { select } from "../records/query.ts"
import { getRecord, listRecords, pickKind, RecordError } from "../records/store.ts"
import { recordOutput } from "../run/exec/record.ts"
import { textOf, type Scope } from "../run/scope.ts"
import type { FileNode, FlowsConfig, Json, WaitCheck, WaitFiles, WaitFor, WaitRecord } from "../types.ts"
import { kindOf, SEEN, unsafeGlob } from "./parse.ts"

const MAIL_MAX = 25 * 1024 * 1024

const idOf = (spec: WaitRecord, scope: Scope) => {
  if (spec.id === undefined) return
  const id = textOf(renderTemplate(spec.id, scope)).trim()
  if (!id) throw new RecordError("unknown_record", "`for.record.id` is empty: it needs the id of a record")
  return id
}

function pathsOf(spec: WaitFiles, scope: Scope): string[] {
  return spec.paths.map((glob) => {
    const path = textOf(renderTemplate(glob, scope)).trim()
    if (unsafeGlob(path)) throw new Error(`"${path.slice(0, 200)}" is not a path inside the project`)
    return path
  })
}

/** What it waits for, in words. Fails when a template gives nothing to look for. */
export function describe(it: WaitFor, scope: Scope): string {
  if ("record" in it) return `${it.record.kind} ${idOf(it.record, scope) ?? "record"}`
  if ("files" in it) return `a file ${pathsOf(it.files, scope).join(" or ")}`
  return `an answer of ${it.check.connection} (${it.check.tool ?? textOf(renderTemplate(it.check.get!, scope)).slice(0, 200)})`
}

export const arrived = (it: WaitFor, value: Json): Json => ({ arrived: value !== null, [SEEN[kindOf(it)]]: value })

function record(root: string, spec: WaitRecord, scope: Scope): Json | undefined {
  const kinds = loadKinds(root)
  const def = pickKind(kinds, spec.kind)
  const id = idOf(spec, scope)
  const one = id === undefined ? undefined : getRecord(root, def, id)
  if (one?.record.broken) throw new RecordError("invalid_record", `${id} does not fit its kind: ${one.problems.find((p) => p.severity === "error")?.message}`)
  const among = id === undefined ? listRecords(root, spec.kind, kinds).records.filter((r) => !r.broken) : one ? [one.record] : []
  const [found] = select(among, { where: spec.when, sort: "id", limit: 1, scope }, [def])
  return found && recordOutput(found)
}

/** What a file holds, as a `file` node would read it. Null for one that has to be converted first. */
function dataOf(root: string, path: string): Json {
  const format = formatOf(path)
  const full = join(root, path)
  if (format === "eml") {
    if (statSync(full).size > MAIL_MAX) throw new Error("it is larger than 25 MB")
    const mail = readEml(readFileSync(full))
    return { ...mail, attachments: mail.attachments.map(({ name, type, data }) => ({ name, type, size: data.length })) } as unknown as Json
  }
  if (isReadDoc(format)) return null
  return decode({ type: "file", action: "read", path } as FileNode, format, read(full, path), path)
}

/** `seen` holds the files looked at before that were not it, by path and signature. */
function file(root: string, spec: WaitFiles, scope: Scope, seen: Set<string>): Json | undefined {
  let problem: string | undefined
  for (const { path, signature } of listFiles(root, pathsOf(spec, scope))) {
    const key = `${path} ${signature}`
    if (seen.has(key)) continue
    try {
      const stat = statSync(join(root, path))
      if (Date.now() - Math.max(stat.mtimeMs, stat.ctimeMs) < STABLE_MS) continue
      let data: Json = null
      try { data = dataOf(root, path) } catch (e) { if (spec.when?.includes("file.data")) throw e }
      const found = { path, name: basename(path), data }
      if (spec.when === undefined || truthy(evaluate(spec.when, { ...scope, file: found }))) return found
      seen.add(key)
    } catch (e) {
      problem ??= `${path}: ${(e as Error).message}`
    }
  }
  if (problem) throw new Error(problem)
}

/** Looks on the disk now. */
export const lookHere = (root: string, it: Exclude<WaitFor, { check: WaitCheck }>, scope: Scope, seen: Set<string>): Json | undefined =>
  "record" in it ? record(root, it.record, scope) : file(root, it.files, scope, seen)

/** Asks the connection once. */
export async function lookThere(root: string, config: FlowsConfig, spec: WaitCheck, scope: Scope, signal: AbortSignal): Promise<Json | undefined> {
  const result = await ask(root, config, spec, signal, scope)
  try {
    return truthy(evaluate(spec.when, { ...scope, result })) ? result : undefined
  } catch (e) {
    throw new ConnectError("bad_when", `when: ${(e as Error).message}`, false)
  }
}

/** For a dry run, which does not wait: the record or the file as it is now. */
export function standIn(root: string, it: WaitFor, scope: Scope): Json | undefined {
  if ("check" in it) return
  try {
    return lookHere(root, "record" in it && it.record.id !== undefined ? { record: { ...it.record, when: undefined } } : it, scope, new Set())
  } catch { return }
}
