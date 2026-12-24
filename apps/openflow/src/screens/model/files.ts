// The files a run kept: where to get them, which may be shown, and how they are described.
import type { Artifact, RunState } from "../../../../../src/flow/types.ts"

export type RunFile = Artifact & { node: string }

export function filesOf(run: RunState, only?: string): RunFile[] {
  return Object.values(run.nodes).filter((n) => only === undefined || n.id === only).flatMap((n) => (n.artifacts ?? []).map((a) => ({ ...a, node: n.id })))
}

/** Only these are drawn. SVG and HTML can carry scripts, so they are only ever downloaded. */
const SHOWN = ["image/png", "image/jpeg", "image/gif", "image/webp"]

export function previewType(file: Pick<Artifact, "type">): string | undefined {
  const type = file.type.split(";")[0]!.trim().toLowerCase()
  return SHOWN.includes(type) ? type : undefined
}

/**
 * The address under /api/flow. `path` is relative to the run folder, where the files are under `files/`, which the
 * address already says. A path that would step out of it has no address.
 */
export function fileAddress(run: string, path: string): string | undefined {
  const parts = path.replace(/^files\//, "").split("/")
  if (parts.some((p) => p === "" || p === "." || p === "..")) return undefined
  return `/runs/${encodeURIComponent(run)}/files/${parts.map(encodeURIComponent).join("/")}`
}

/** The name without its folders, which only say where the step wrote it. */
export const fileName = (file: Pick<Artifact, "name">): string => file.name.split("/").pop() || file.name

const TYPES: Record<string, string> = { "image/jpeg": "JPEG", "image/svg+xml": "SVG", "text/plain": "text", "text/markdown": "Markdown", "application/octet-stream": "file" }

/** "PNG", "CSV", or the type as written when it has no short name. */
export function typeText(file: Pick<Artifact, "type">): string {
  const type = file.type.split(";")[0]!.trim().toLowerCase()
  const short = type.split("/")[1] ?? ""
  return TYPES[type] ?? (/^[a-z]{2,4}$/.test(short) ? short.toUpperCase() : type)
}

export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
