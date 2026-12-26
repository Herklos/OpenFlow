// A docx or odt that a model can not take, as a text file in the node's folder.
import { writeFileSync } from "node:fs"
import { basename, extname, join } from "node:path"
import { readDocument } from "../files/convert/document.ts"
import type { Attachment, FlowsConfig, Json } from "../types.ts"

export const asText = (root: string, config: FlowsConfig, dir: string, signal: AbortSignal) => async (file: Attachment): Promise<Attachment | undefined> => {
  const format = extname(file.name).slice(1).toLowerCase() as "docx" | "odt"
  let value: Json
  // A damaged file is left out like any other that can not be given.
  try { value = await readDocument({ root, config, signal, path: file.path, name: file.name }, format) } catch { return }
  const { text } = value as { text: string }
  if (!text) return
  const path = join(dir, `${basename(file.name, extname(file.name))}.${format}.txt`)
  writeFileSync(path, text)
  return { path, name: `${file.name} (as text)`, type: "text/plain" }
}
