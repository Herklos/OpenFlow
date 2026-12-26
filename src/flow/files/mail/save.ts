// A mail read by a `file` node: its attachments are kept with the run, and listed like its artifacts.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { runDir } from "../../run/journal.ts"
import type { Artifact, Json } from "../../types.ts"
import { FileError } from "../paths.ts"
import type { FileJob } from "../run.ts"
import { readEml } from "./eml.ts"

export function readMail(job: FileJob, source: Buffer, name: string, saved: Artifact[]): Json {
  let mail: ReturnType<typeof readEml>
  try { mail = readEml(source) } catch (error) {
    if (error instanceof FileError) throw new FileError(error.code, `${name}: ${error.message}`)
    throw error
  }
  const where = ["files", job.node.id, job.index === undefined ? String(job.visit) : `${job.visit}.${job.index}`]
  const attachments = mail.attachments.map((one) => {
    // Numbered over every file of the node: two messages may both carry `invoice.pdf`.
    const file = `${saved.length + 1}-${one.name}`
    const path = [...where, file].join("/")
    mkdirSync(join(runDir(job.root, job.run), ...where), { recursive: true })
    writeFileSync(join(runDir(job.root, job.run), path), one.data)
    saved.push({ name: file, path, size: one.data.length, type: one.type, visit: job.visit, ...(job.index === undefined ? {} : { index: job.index }) })
    return { name: one.name, type: one.type, size: one.data.length, path }
  })
  return { ...mail, attachments } as unknown as Json
}
