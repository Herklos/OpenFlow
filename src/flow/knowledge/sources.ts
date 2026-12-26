// The documents of a source: files of the project, records of a kind, or what the runs of a flow put out.
import { readFileSync, statSync } from "node:fs"
import { FileError, resolveIn } from "../files/paths.ts"
import { bodyIsPersonal, hide, personalNames, publicRecord, runNeedles, titleIsPersonal } from "../privacy/fields.ts"
import { loadKinds } from "../records/kinds.ts"
import { queryRecords } from "../records/list.ts"
import { findFiles } from "../run/artifacts/glob.ts"
import { journalPath } from "../run/journal.ts"
import { readRun, runHead, runIds } from "../run/read.ts"
import type { Json, KnowledgeSource } from "../types.ts"
import { markdown, plain, type Cut } from "./passages.ts"

const FILE_MAX = 2 * 1024 * 1024
const FILES_MAX = 20_000

export class KnowledgeError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** `stamp` is cheap to get and changes when the document may have; `load` gives its text and how to cut it. */
export type Doc = { key: string; stamp: string; load: () => { text: string; cut: () => Cut[] } }

function files(root: string, globs: string[], skipped: string[]): Doc[] {
  const names = new Set<string>()
  for (const glob of globs) for (const name of findFiles(root, glob).files) names.add(name)
  if (names.size > FILES_MAX) throw new KnowledgeError("too_large", `the source matches more than ${FILES_MAX} files: name narrower ones in knowledge.<name>.paths`)
  return [...names].sort().flatMap((name): Doc[] => {
    try {
      const path = resolveIn(root, name, false)
      const stat = statSync(path)
      if (stat.size > FILE_MAX) {
        skipped.push(`${name} is larger than 2 MB and is left out`)
        return []
      }
      const load = () => {
        const text = readFileSync(path, "utf8")
        const binary = text.includes("\0")
        return { text, cut: () => (binary ? [] : /\.(md|markdown|mdx)$/i.test(name) ? markdown(text) : plain(text)) }
      }
      return [{ key: name, stamp: `${stat.mtimeMs}:${stat.size}`, load }]
    } catch (error) {
      if (!(error instanceof FileError)) throw error
      skipped.push(error.message)
      return []
    }
  })
}

function records(root: string, { kind, where, fields: only }: Extract<KnowledgeSource, { kind: string }>, skipped: string[]): Doc[] {
  const kinds = loadKinds(root)
  const found = queryRecords(root, kinds, { kind, where })
  const def = kinds.find((k) => k.name === kind)!.def!
  const withheld = [...personalNames(def.fields), ...(titleIsPersonal(def) ? ["title"] : []), ...(bodyIsPersonal(def) ? ["body"] : [])].filter((name) => !only?.includes(name))
  const broken = found.records.filter((r) => r.broken)
  if (broken.length) skipped.push(`left out, they do not fit their kind: ${broken.map((r) => r.id).join(", ")}`)
  return found.records.filter((r) => !r.broken).map((record): Doc => {
    const shown = publicRecord(def, record, only)
    const fields = Object.entries(shown.fields).flatMap(([name, value]) => (value === null || value === "" || (only && !only.includes(name)) ? [] : [`${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`]))
    const text = [...fields, "", ...(!only || only.includes("body") ? [shown.body] : [])].join("\n")
    const load = () => ({ text: `${shown.title}\n${text}`, cut: () => markdown(text).map((c) => ({ ...c, anchor: "", title: [shown.title, c.title].filter(Boolean).join(" > ") })) })
    return { key: record.id, stamp: `${record.hash}${only ? `:${only.join()}` : ""}${withheld.length ? `-${withheld.join()}` : ""}`, load }
  })
}

const outputText = (value: Json) => (typeof value === "string" ? value : JSON.stringify(value, null, 2))

function runs(root: string, flow: string): Doc[] {
  return runIds(root).flatMap((id): Doc[] => {
    if (runHead(root, id)?.flow !== flow) return []
    let stat: ReturnType<typeof statSync>
    try { stat = statSync(journalPath(root, id)) } catch { return [] }
    const load = () => {
      const run = readRun(root, id)
      const outputs = run?.status === "succeeded" ? Object.entries(run.outputs ?? {}) : []
      const needles = run ? runNeedles(root, run) : []
      const text = hide(needles, outputs.map(([name, value]) => `## ${name}\n\n${outputText(value as Json)}`).join("\n\n"))
      return { text, cut: () => plain(text, hide(needles, run?.title ?? flow)) }
    }
    return [{ key: id, stamp: `${stat.mtimeMs}:${stat.size}`, load }]
  })
}

export function documents(root: string, source: KnowledgeSource, skipped: string[]): Doc[] {
  if ("paths" in source) return files(root, source.paths, skipped)
  if ("kind" in source) return records(root, source, skipped)
  return runs(root, source.runs)
}
