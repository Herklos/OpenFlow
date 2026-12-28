// `record` nodes. The host runs them itself, at once, so the lock it holds covers the write.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { renderTemplate } from "../../def/index.ts"
import { isBlank } from "../../records/fields.ts"
import { loadKinds } from "../../records/kinds.ts"
import { duplicates } from "../../records/merge/duplicates.ts"
import { joinPair, keepApart } from "../../records/merge/people.ts"
import { select } from "../../records/query.ts"
import { getRecord, listRecords, pickKind, problemText, RecordError, relativeFile, type StoredRecord } from "../../records/store.ts"
import { addNote, addToRecord, createRecord, deleteRecord, updateRecord, upsertRecord, type AddMark, type Writer } from "../../records/write.ts"
import type { Json, RecordNode } from "../../types.ts"
import { nodeDir } from "../journal.ts"
import { textOf, type Scope } from "../scope.ts"
import { fail, messageOf, type Outcome } from "./outcome.ts"

const FIND_LIMIT = 100

export type RecordJob = { root: string; node: RecordNode; run: string; visit: number; /** The first visit whose records `create` takes over. */ since?: number; /** In a subflow: see `Source.via`. */ via?: string; index?: number; scope: Scope; now: Date }

/** A record as a node's output: what is on disk, without the bookkeeping. */
const output = ({ source, broken, ...record }: StoredRecord): Json => record as unknown as Json

/** A template that gives nothing leaves the field as it is: only a `null` written in the flow clears it. */
export function renderValues(node: RecordNode, scope: Scope) {
  const fields = Object.fromEntries(Object.entries(node.fields).flatMap(([name, value]) => {
    const rendered = renderTemplate(value, scope)
    return rendered === null && value !== null ? [] : [[name, rendered]]
  }))
  const add = node.add && Object.fromEntries(Object.entries(node.add).map(([name, value]) => [name, renderTemplate(value, scope)]))
  return {
    ...(add ? { add } : {}),
    id: node.record === undefined ? "" : textOf(renderTemplate(node.record, scope)).trim(),
    values: { fields, ...(node.body === undefined ? {} : { body: textOf(renderTemplate(node.body, scope, { text: true })) }) },
    ...(node.text === undefined ? {} : { text: textOf(renderTemplate(node.text, scope, { text: true })) }),
  }
}

/** What a find left out, and why, in the node's log. */
function note(job: RecordJob, lines: string[]) {
  if (!lines.length) return
  const dir = nodeDir(job.root, job.run, job.node.id, job.visit, job.index)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "log.txt"), lines.map((line) => `${line}\n`).join(""))
}

const markPath = (job: RecordJob, visit: number) => join(nodeDir(job.root, job.run, job.node.id, visit, job.index), "add.json")

function marked(job: RecordJob): AddMark | undefined {
  for (let visit = job.visit; visit >= (job.since ?? 1); visit--) {
    try { return JSON.parse(readFileSync(markPath(job, visit), "utf8")) as AddMark } catch { /* none in this visit */ }
  }
}

function keep(job: RecordJob, mark: AddMark) {
  mkdirSync(nodeDir(job.root, job.run, job.node.id, job.visit, job.index), { recursive: true })
  writeFileSync(markPath(job, job.visit), JSON.stringify(mark))
}

function perform(job: RecordJob): Json {
  const { root, node, scope } = job
  const writer: Writer = { root, kinds: loadKinds(root), by: job.run, now: job.now }
  const def = pickKind(writer.kinds, node.kind)
  if (node.action === "find") {
    const { records, problems } = listRecords(root, node.kind, writer.kinds)
    note(job, problems.filter((p) => p.severity === "error").map((p) => `left out: ${problemText(p)}`))
    const found = select(records.filter((r) => !r.broken), { where: node.where, sort: node.sort, limit: node.limit ?? FIND_LIMIT, scope }, [def])
    return found.map(output)
  }
  if (node.action === "duplicates") return duplicates(root, writer.kinds, node.kind).slice(0, node.limit ?? FIND_LIMIT).map(({ keep, gone, same }) => ({ keep: keep.id, gone: gone.id, same }))
  const { id, values, text, add } = renderValues(node, scope)
  // A template that gives '' for what is no text gives nothing: only a '' or `null` written in the flow empties it.
  values.fields = Object.fromEntries(Object.entries(values.fields).filter(([name, value]) => node.fields[name] === "" || !isBlank(Object.hasOwn(def.fields, name) ? def.fields[name] : undefined, value)))
  if (node.action === "merge" || node.action === "ignore") {
    const other = textOf(renderTemplate(node.with!, scope)).trim()
    if (!id || !other) throw new RecordError("unknown_record", `node "${node.id}" needs two ids: \`record\` and \`with\``)
    for (const one of [id, other]) if (!one.startsWith(`${def.prefix}-`)) throw new RecordError("unknown_record", `node "${node.id}" works on ${node.kind}, whose ids start with ${def.prefix}-`)
    if (node.action === "ignore") return keepApart(root, id, other, job.now, job.run)
    const joined = joinPair(writer, id, other)
    note(job, (joined.left ?? []).map((line) => `still to do by hand: ${line}`))
    return joined
  }
  const source = { run: job.run, node: node.id, index: job.index, visit: job.visit, ...(job.via ? { via: job.via } : {}) }
  if (node.action === "create" && node.key !== undefined) {
    const { record, created, others } = upsertRecord(writer, node.kind, node.key, values, source, job.since ?? 1)
    note(job, others.length ? [`updated ${record.id}; ${others.join(", ")} have the same ${node.key} too`] : [])
    return { ...(output(record) as Record<string, Json>), created }
  }
  if (node.action === "create") return output(createRecord(writer, node.kind, values, source, job.since ?? 1))
  if (!id && node.action === "get" && !node.required) return null
  if (!id) throw new RecordError("unknown_record", `"record" is empty: node "${node.id}" needs the id of a record`)
  if (node.action === "note") return output(addNote(writer, node.kind, id, text, source, job.since ?? 1))
  if (node.action === "update" && add) return output(addToRecord(writer, node.kind, id, add, values, { source, since: job.since ?? 1, mark: marked(job), note: (mark) => keep(job, mark) }))
  if (node.action === "update") return output(updateRecord(writer, node.kind, id, values))
  if (node.action === "delete") return { id, deleted: deleteRecord(writer, node.kind, id) }
  const found = getRecord(root, def, id)
  if (!found) {
    if (node.required) throw new RecordError("unknown_record", `there is no ${node.kind} "${id}": check the id`)
    return null
  }
  if (found.record.broken) {
    throw new RecordError("invalid_record", `${relativeFile(def.name, id)} does not fit its kind: ${found.problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`).join("; ")}`)
  }
  return output(found.record)
}

export function runRecord(job: RecordJob): Outcome {
  try {
    return { status: "succeeded", output: perform(job) }
  } catch (error) {
    // Trying again gives the same answer: the values or the files have to change first.
    if (error instanceof RecordError) return fail(error.code, error.message, false)
    return fail("record_failed", messageOf(error))
  }
}
