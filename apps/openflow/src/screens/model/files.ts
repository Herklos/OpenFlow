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

export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
