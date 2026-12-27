// Which programs turn documents into text and Markdown into documents: found on the PATH, or named in config.yaml.
import { accessSync, constants } from "node:fs"
import { delimiter, join } from "node:path"
import type { Problems } from "../../def/check.ts"
import type { FlowsConfig, Json } from "../../types.ts"

export const READ_DOCS = ["pdf", "docx", "odt", "xlsx"] as const
export const WRITE_DOCS = ["docx", "pdf", "html"] as const
export type ReadDoc = (typeof READ_DOCS)[number]
export type WriteDoc = (typeof WRITE_DOCS)[number]

export const LANG = /^[A-Za-z]{2,}(_[A-Za-z0-9]+)*(\+[A-Za-z]{2,}(_[A-Za-z0-9]+)*)*$/
export const LANG_HINT = "is a language as the reading program names it, such as eng, fra or deu+eng"

/** `image` reads the text of a picture, `ocr_pages` turns a scanned PDF into pictures. */
const SCANS = ["image", "ocr_pages"]
const KEYS = [...READ_DOCS, ...WRITE_DOCS.map((f) => `write_${f}`), ...SCANS]

export function converterConfig(problems: Problems, value: Record<string, Json> | undefined): FlowsConfig["converters"] {
  if (!value) return
  const out: Record<string, string[]> = {}
  for (const [key, command] of Object.entries(value)) {
    const path = `converters.${key}`
    if (!KEYS.includes(key)) problems.error(path, `unknown converter: use ${KEYS.join(", ")}`)
    else if (!Array.isArray(command) || !command.length || !command.every((a) => typeof a === "string") || !command.some((a) => (a as string).includes("{file}"))) problems.error(path, 'needs the program and its arguments, with "{file}" where the input goes')
    else if (key === "ocr_pages" && !(command as string[]).some((a) => a.includes("{outdir}"))) problems.error(path, 'needs "{outdir}" where the program writes one picture for each page')
    else out[key] = command as string[]
  }
  return out
}

export function onPath(name: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.PATH ?? "").split(delimiter).some((dir) => {
    try { accessSync(join(dir, name), constants.X_OK); return !!dir } catch { return false }
  })
}

/** One run of a program. `out` names the file it leaves in the scratch folder; without it, what it prints is the result. */
export type Step = { command: string[]; out?: string }

const INSTALL: Record<string, string> = {
  pdftotext: "pdftotext (apt install poppler-utils, brew install poppler)",
  pandoc: "pandoc (apt install pandoc, brew install pandoc)",
  tesseract: "tesseract (apt install tesseract-ocr, brew install tesseract)",
  pdftoppm: "pdftoppm (apt install poppler-utils, brew install poppler)",
  soffice: "LibreOffice for soffice (apt install libreoffice, brew install --cask libreoffice)",
}

const SHEETS = "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1"
const office = (to: string, file: string) => ["soffice", "-env:UserInstallation=file://{scratch}/profile", "--headless", "--norestore", "--convert-to", to, "--outdir", "{outdir}", file]
// The text is often written by a model and the result opened by a person: no raw HTML, and no picture, which
// pandoc would fetch from any path the text names. (`--sandbox` can not write docx with every packaged pandoc.)
const MARKDOWN = ["pandoc", "-f", "markdown-raw_html-raw_attribute-yaml_metadata_block", "--lua-filter={scratch}/no-pictures.lua"]

const DEFAULTS: Record<string, Step[][]> = {
  pdf: [[{ command: ["pdftotext", "-layout", "-enc", "UTF-8", "{file}", "-"] }]],
  docx: [[{ command: ["pandoc", "--sandbox", "-f", "docx", "-t", "plain", "--wrap=none", "{file}"] }], [{ command: office("txt:Text (encoded):UTF8", "{file}"), out: "in.txt" }]],
  odt: [[{ command: ["pandoc", "--sandbox", "-f", "odt", "-t", "plain", "--wrap=none", "{file}"] }], [{ command: office("txt:Text (encoded):UTF8", "{file}"), out: "in.txt" }]],
  xlsx: [[{ command: office(SHEETS, "{file}"), out: "*.csv" }]],
  write_docx: [[{ command: [...MARKDOWN, "-t", "docx", "--reference-doc={template}", "-o", "{out}", "{file}"], out: "out.docx" }]],
  write_html: [[{ command: [...MARKDOWN, "-t", "html5", "--standalone", "--metadata", "pagetitle={title}", "--include-in-header={template}", "-o", "{out}", "{file}"], out: "out.html" }]],
  image: [[{ command: ["tesseract", "{file}", "-", "-l", "{lang}"] }]],
  // Scaled by the long side, so that a page declared very large does not make a picture of billions of dots.
  ocr_pages: [[{ command: ["pdftoppm", "-png", "-scale-to", "3000", "-f", "1", "-l", "{pages}", "{file}", "{outdir}/page"], out: "*" }]],
  // pandoc needs a TeX to make a PDF; LibreOffice is the more common of the two, so the way goes through docx.
  write_pdf: [[
    { command: [...MARKDOWN, "-t", "docx", "--reference-doc={template}", "-o", "{scratch}/out.docx", "{file}"], out: "out.docx" },
    { command: office("pdf", "{scratch}/out.docx"), out: "out.pdf" },
  ]],
}

/** The steps for `key`, or what has to be installed. */
export function stepsFor(config: FlowsConfig, key: string, env: NodeJS.ProcessEnv = process.env): { steps: Step[] } | { missing: string } {
  const own = config.converters?.[key]
  if (own) {
    const outdir = own.some((a) => a.includes("{outdir}"))
    const out = key.startsWith("write_") ? `out.${key.slice(6)}` : outdir ? (key === "xlsx" ? "*.csv" : key === "ocr_pages" ? "*" : "in.txt") : undefined
    return { steps: [{ command: own, ...(out ? { out } : {}) }] }
  }
  const choices = DEFAULTS[key]!
  const found = choices.find((steps) => steps.every((s) => onPath(s.command[0]!, env)))
  if (found) return { steps: found }
  const wanted = choices.map((steps) => steps.map((s) => s.command[0]!).filter((name) => !onPath(name, env)))
  const needs = wanted.map((names) => names.map((name) => INSTALL[name]).join(" and "))
  return { missing: `install ${needs.join(", or ")}, or set converters.${key} in .flows/config.yaml` }
}

/** For `doctor`: one line for what can be read and written here, one per thing that can not. */
export function converterReport(config: FlowsConfig): { level: "ok" | "warn"; detail: string }[] {
  const names = [...READ_DOCS, ...WRITE_DOCS.map((f) => `write_${f}`)].map((key) => ({ key, found: stepsFor(config, key) }))
  const label = (key: string) => key.replace("write_", "")
  const usable = (write: boolean) => names.filter((n) => "steps" in n.found && n.key.startsWith("write_") === write).map((n) => label(n.key)).join(", ") || "nothing"
  return [
    { level: "ok", detail: `reads text, csv, json, yaml, markdown, image${usable(false) === "nothing" ? "" : `, ${usable(false)}`}${usable(true) === "nothing" ? "" : `; writes ${usable(true)} from Markdown`}` },
    ...names.flatMap((n) => ("missing" in n.found ? [{ level: "warn" as const, detail: `cannot ${n.key.startsWith("write_") ? "write" : "read"} ${label(n.key)}: ${n.found.missing}` }] : [])),
    scanReport(config),
  ]
}

function scanReport(config: FlowsConfig): { level: "ok" | "warn"; detail: string } {
  const picture = stepsFor(config, "image")
  if ("missing" in picture) return { level: "warn", detail: `cannot read scans, so a picture or a scanned PDF has no text: ${picture.missing}` }
  const pages = stepsFor(config, "ocr_pages")
  const program = picture.steps[0]!.command[0]!.split("/").at(-1)!
  if ("missing" in pages) return { level: "warn", detail: `reads scanned pictures with ${program}, but no scanned PDF: ${pages.missing}` }
  return { level: "ok", detail: `reads scans (pictures and scanned PDF) with ${program}` }
}
