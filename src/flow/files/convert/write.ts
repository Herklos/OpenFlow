// Markdown as a document.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs"
import { basename, extname, join } from "node:path"
import type { FlowsConfig } from "../../types.ts"
import { FileError } from "../paths.ts"
import { convertWith, withScratch } from "./pipeline.ts"
import { stepsFor, type WriteDoc } from "./programs.ts"

export type WriteJob = { root: string; config: FlowsConfig; signal: AbortSignal; name: string; markdown: string; /** A real path. */ template?: string }

export async function writeDocument(job: WriteJob, format: WriteDoc): Promise<Buffer> {
  const found = stepsFor(job.config, `write_${format}`)
  if ("missing" in found) throw new FileError("no_converter", `cannot write "${job.name}": ${found.missing}`)
  return withScratch(async (scratch) => {
    const file = join(scratch, "in.md")
    writeFileSync(file, job.markdown)
    writeFileSync(join(scratch, "no-pictures.lua"), "function Image(el) return el.caption end\n")
    let template: string | undefined
    if (job.template !== undefined) {
      if (format === "html") {
        template = join(scratch, "style.html")
        writeFileSync(template, `<style>\n${readFileSync(job.template, "utf8").replaceAll("</style", "<\\/style")}\n</style>\n`)
      } else {
        template = join(scratch, "reference.docx")
        copyFileSync(job.template, template)
      }
    }
    const title = basename(job.name, extname(job.name))
    const out = await convertWith(found.steps, { root: job.root, config: job.config, scratch, signal: job.signal }, { file, template, title })
    return out[0]!.data
  })
}
