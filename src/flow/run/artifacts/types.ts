import { extname } from "node:path"

const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".txt": "text/plain", ".log": "text/plain", ".md": "text/markdown", ".csv": "text/csv",
  ".html": "text/html", ".htm": "text/html", ".json": "application/json", ".xml": "application/xml", ".yaml": "application/yaml", ".yml": "application/yaml",
  ".zip": "application/zip", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

export const mimeOf = (name: string) => TYPES[extname(name).toLowerCase()] ?? "application/octet-stream"

/** The ending of a file of this type, with its dot; none for a type that is not known. */
export const extensionOf = (type: string) => Object.entries(TYPES).find(([, known]) => known === type.split(";")[0]!.trim().toLowerCase())?.[0] ?? ""
