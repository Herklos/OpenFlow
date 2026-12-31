// What an attempt has used while it works, kept beside its log: a host that dies, or a cancelled attempt, has spent it all the same.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { writeSafely } from "../../disk/write.ts"
import type { Usage } from "../../types.ts"
import type { Outcome } from "../exec/outcome.ts"
import { nodeDir } from "../journal.ts"
import type { Position } from "../live.ts"

export type Used = { usage: Usage; model?: string; /** The provider's session, and the last thing the agent did: what a stop has to go on. */ session?: string; doing?: string }

const file = (root: string, run: string, at: Position) => join(nodeDir(root, run, at.node, at.visit, at.index), "usage.json")

export function writeUsed(root: string, run: string, at: Position, used: Used): void {
  try { writeSafely(file(root, run, at), JSON.stringify({ attempt: at.attempt, ...used })) } catch { /* the figure at the end of the attempt still counts */ }
}

export function readUsed(root: string, run: string, at: Position): Used | undefined {
  try {
    const { attempt, usage, model, session, doing } = JSON.parse(readFileSync(file(root, run, at), "utf8")) as Used & { attempt: number }
    return attempt === at.attempt && usage ? { usage, ...(model ? { model } : {}), ...(session ? { session } : {}), ...(doing ? { doing } : {}) } : undefined
  } catch { return undefined }
}

/** What the journal is told of an attempt whose end it does not wait for. */
export const lateUsed = ({ usage, model }: Outcome): Used | undefined => (usage && Object.values(usage).some(Boolean) ? { usage, ...(model ? { model } : {}) } : undefined)
