// The text of a picture, and of a PDF that holds only pictures of its pages: each page is made a picture, kept in
// the node's folder, and read one after the other.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { FileError } from "../paths.ts"
import type { ReadJob } from "./document.ts"
import { convertWith, withScratch } from "./pipeline.ts"
import { LANG, LANG_HINT, stepsFor, type Step } from "./programs.ts"

export const OCR_PAGES = 20
export type Scan = { text?: string; ocr?: true; reason?: string }

async function picture(job: ReadJob, steps: Step[], path: string, extension: string): Promise<string> {
  return withScratch(async (scratch) => {
    const file = join(scratch, `in.${extension}`)
    copyFileSync(path, file)
    const out = await convertWith(steps, { root: job.root, config: job.config, scratch, signal: job.signal }, { file, lang: job.ocr!.lang })
    return out[0]!.data.toString("utf8").replace(/\f/g, "\n").trim()
  })
}

async function document(job: ReadJob, read: Step[], split: Step[]): Promise<Scan> {
  const dir = job.ocr!.pages
  const pages = await withScratch(async (scratch) => {
    const file = join(scratch, "in.pdf")
    copyFileSync(job.path, file)
    // One more than are read, to know that there are more.
    return convertWith(split, { root: job.root, config: job.config, scratch, signal: job.signal }, { file, pages: String(OCR_PAGES + 1) }, OCR_PAGES + 1)
  })
  // A node run again starts its pages over.
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const texts: string[] = []
  for (const [i, page] of pages.slice(0, OCR_PAGES).entries()) {
    const extension = extname(page.name).slice(1).toLowerCase() || "png"
    const path = join(dir, `page-${String(i + 1).padStart(2, "0")}.${extension}`)
    writeFileSync(path, page.data)
    texts.push(await picture(job, read, path, extension))
  }
  const more = pages.length > OCR_PAGES ? { reason: `only the first ${OCR_PAGES} pages of "${job.name}" were read` } : {}
  return { text: texts.filter(Boolean).join("\n\n"), ocr: true, ...more }
}

/**
 * Nothing where it is off or there is no program, as before scans were read. A program that fails leaves the scan
 * unread and says why, so that a flow can still hand the file to a person.
 */
export async function readScan(job: ReadJob, kind: "image" | "pdf", type: string): Promise<Scan> {
  if (!job.ocr) return {}
  const read = stepsFor(job.config, "image")
  if ("missing" in read) return {}
  const split = kind === "pdf" ? stepsFor(job.config, "ocr_pages") : undefined
  if (split && "missing" in split) return {}
  const { lang } = job.ocr
  if (lang !== undefined && !LANG.test(lang)) throw new FileError("invalid_lang", `\`lang\` ${LANG_HINT}: got "${lang.slice(0, 40)}"`)
  try {
    if (split) return await document(job, read.steps, split.steps)
    return { text: await picture(job, read.steps, job.path, type.replace("image/", "")), ocr: true }
  } catch (error) {
    if (!(error instanceof FileError) || job.signal.aborted) throw error
    const hint = lang ? ` (with lang "${lang}": the data of each language has to be installed, and tesseract names them by three letters)` : ""
    return { reason: `could not read the scan "${job.name}": ${error.message}${hint}` }
  }
}
