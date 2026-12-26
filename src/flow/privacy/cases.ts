// Evaluation cases that hold a person. The files are in git, so they are changed only when a person said so.
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isSeq, parseDocument } from "yaml"
import { evalDir, evalPath, listEvals } from "../evals/file.ts"
import { foundIn, type Needle } from "./match.ts"
import type { CaseHit } from "./types.ts"

function matching(source: string, needles: Needle[]) {
  const document = parseDocument(source)
  const list = document.get("cases")
  const items = isSeq(list) ? ((document.toJS() as { cases: { name?: string }[] }).cases) : []
  // A case that only names the record's id says nothing about who it was.
  const at = items.flatMap((item, i) => {
    const labels = foundIn(needles, item)
    return labels.size && !(labels.size === 1 && labels.has("record id")) ? [{ i, name: String(item?.name ?? `case ${i + 1}`) }] : []
  })
  return { document, at, all: items.length }
}

export function traceCases(root: string, needles: Needle[]): CaseHit[] {
  return listEvals(root).flatMap((name): CaseHit[] => {
    const { at } = matching(readFileSync(evalPath(root, name), "utf8"), needles)
    return at.length ? [{ path: `.flows/evals/${name}.yaml`, cases: at.map((c) => c.name) }] : []
  })
}

/** Takes the matching cases out. A file left without one is removed: an evaluation needs a case. */
export function removeCases(root: string, path: string, needles: Needle[]): void {
  const file = join(evalDir(root), path.slice(path.lastIndexOf("/") + 1))
  const { document, at, all } = matching(readFileSync(file, "utf8"), needles)
  if (at.length === all) return rmSync(file, { force: true })
  for (const { i } of [...at].reverse()) document.deleteIn(["cases", i])
  writeFileSync(file, String(document))
}
