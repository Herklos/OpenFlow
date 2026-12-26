// Hands text to the browser as a file.
import { fileName } from "./sheet.ts"

const TYPES = { csv: "text/csv", json: "application/json" }

export function saveText(name: string, ending: keyof typeof TYPES, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: TYPES[ending] }))
  Object.assign(document.createElement("a"), { href: url, download: fileName(name, ending) }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
