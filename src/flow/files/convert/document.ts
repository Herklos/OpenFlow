// A document as a value: its text, the sheets of a workbook as tables, or what a picture is.
import { copyFileSync, readFileSync, statSync } from "node:fs"
import { basename, extname, join } from "node:path"
import type { FlowsConfig, Json } from "../../types.ts"
import { parseCsv, unguard } from "../csv.ts"
import { FileError } from "../paths.ts"
import { OUTPUT_MAX } from "./exec.ts"
import { sniffImage } from "./image.ts"
import { readScan } from "./ocr.ts"
import { convertWith, withScratch } from "./pipeline.ts"
import { stepsFor, type ReadDoc } from "./programs.ts"
import { inOrder, sheetNames } from "./sheets.ts"

export type ReadJob = { root: string; config: FlowsConfig; signal: AbortSignal; path: string; name: string; /** Read the text of a scan. `pages` is where the pages of a PDF are kept. */ ocr?: { lang?: string; pages: string } }

/** The first row names the columns; a name that is missing or given twice gets the number of its column. */
function sheet(name: string, text: string) {
  const { rows } = parseCsv(text, ",")
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0)
  const columns: string[] = []
  for (let i = 0; i < width; i++) {
    const own = unguard((rows[0]?.[i] ?? "").trim())
    columns.push(!own ? `column_${i + 1}` : columns.includes(own) ? `${own}_${i + 1}` : own)
  }
  return { name, columns, rows: rows.slice(1).map((row) => Object.fromEntries(columns.map((column, i) => [column, unguard(row[i] ?? "")]))) }
}

/** No converter here: like a scan, so one condition covers both. `reason` says what to install. */
const unread = (format: ReadDoc, reason: string): Json => ({ ...(format === "xlsx" ? { sheets: [] } : {}), text: "", scanned: true, reason })

export async function readDocument(job: ReadJob, format: ReadDoc | "image"): Promise<Json> {
  let size: number
  try {
    const stat = statSync(job.path)
    if (!stat.isFile()) throw new FileError("not_a_file", `"${job.name}" is not a file`)
    size = stat.size
  } catch (error) {
    if (error instanceof FileError) throw error
    throw new FileError("not_found", `there is no file "${job.name}"`)
  }
  if (size > OUTPUT_MAX) throw new FileError("too_large", `"${job.name}" is larger than 20 MB`)
  if (format === "image") {
    const found = sniffImage(readFileSync(job.path))
    if (!found) throw new FileError("invalid_file", `"${job.name}" is not a PNG, JPEG, GIF or WebP picture`)
    // Without a program to read it there is no text, so a flow hands it to an agent.
    return { path: job.name, name: basename(job.name), size, ...found, text: "", scanned: true, ...await readScan(job, "image", found.type) }
  }
  const found = stepsFor(job.config, format)
  if ("missing" in found) return unread(format, `cannot read "${job.name}": ${found.missing}`)
  let names: string[] = []
  let outputs: Awaited<ReturnType<typeof convertWith>>
  try {
    outputs = await withScratch(async (scratch) => {
      const file = join(scratch, `in.${format}`)
      copyFileSync(job.path, file)
      if (format === "xlsx") names = sheetNames(readFileSync(file))
      return convertWith(found.steps, { root: job.root, config: job.config, scratch, signal: job.signal }, { file })
    })
  } catch (error) {
    if (error instanceof FileError && error.code === "sandbox_unavailable") return unread(format, `cannot read "${job.name}": ${error.message}`)
    throw error
  }
  if (format === "xlsx") {
    // soffice names each sheet's file `in-<sheet>.csv`.
    const sheets = outputs.map((o) => sheet(extname(o.name) ? o.name.replace(/^in-|\.csv$/g, "") : "Sheet1", o.data.toString("utf8")))
    return { sheets: inOrder(sheets, names) }
  }
  const text = outputs[0]!.data.toString("utf8").replace(/\f/g, "\n").trim()
  if (text !== "" || format !== "pdf") return { text, scanned: text === "" }
  return { text, scanned: true, ...await readScan(job, "pdf", "application/pdf") }
}
