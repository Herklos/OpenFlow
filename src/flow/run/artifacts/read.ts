// The artifacts a run lists, and where each one is on disk. Only what the journal names can be read.
import { realpathSync } from "node:fs"
import { join, sep } from "node:path"
import type { Artifact, RunState } from "../../types.ts"
import { runDir } from "../journal.ts"

export type Found = Artifact & { run: string; node: string }

export function artifactsOf(run: RunState): Found[] {
  return Object.values(run.nodes).flatMap((node) => (node.artifacts ?? []).map((a) => ({ ...a, run: run.id, node: node.id })))
}

/** `rest` is the path under files/<node>/: the name of a file, or `<visit>[.<item>]/<name>` as in `path`. */
export function pickArtifact(run: RunState, node: string, rest: string, index?: number): Found | undefined {
  const own = artifactsOf(run).filter((a) => a.node === node)
  return own.find((a) => a.path === `files/${node}/${rest}`) ?? own.find((a) => a.name === rest && (index === undefined || a.index === index))
}

/** Undefined when the file is gone, or a link now leads out of the run's folder. */
export function artifactFile(root: string, artifact: Found): string | undefined {
  try {
    const base = realpathSync(join(runDir(root, artifact.run), "files"))
    const file = realpathSync(join(runDir(root, artifact.run), artifact.path))
    return file.startsWith(base + sep) ? file : undefined
  } catch {
    return
  }
}
