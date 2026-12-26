// `record` nodes. The host runs them itself, at once, so the lock it holds covers the write.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { renderTemplate } from "../../def/index.ts"
import { loadKinds } from "../../records/kinds.ts"
import { select } from "../../records/query.ts"
import { getRecord, listRecords, pickKind, problemText, RecordError, relativeFile, type StoredRecord } from "../../records/store.ts"
import { addNote, createRecord, deleteRecord, updateRecord, upsertRecord, type Writer } from "../../records/write.ts"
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
  return {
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
  const { id, values, text } = renderValues(node, scope)
  const source = { run: job.run, node: node.id, index: job.index, visit: job.visit, ...(job.via ? { via: job.via } : {}) }
  if (node.action === "create" && node.key !== undefined) {
    const { record, created, others } = upsertRecord(writer, node.kind, node.key, values, source, job.since ?? 1)
    note(job, others.length ? [`updated ${record.id}; ${others.join(", ")} have the same ${node.key} too`] : [])
    return { ...(output(record) as Record<string, Json>), created }
  }
  if (node.action === "create") return output(createRecord(writer, node.kind, values, source, job.since ?? 1))
  if (!id) throw new RecordError("unknown_record", `"record" is empty: node "${node.id}" needs the id of a record`)
  if (node.action === "note") return output(addNote(writer, node.kind, id, text, source, job.since ?? 1))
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
