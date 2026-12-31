// Which runs belong to one chain: the run that began it, and those that triggers started after it. Asked only under
// `limits.chain_cost_usd`, so a project without that limit reads nothing for it.
import { readFileSync } from "node:fs"
import type { FlowEvent, RunState } from "../../types.ts"
import { journalPath } from "../journal.ts"
import { runIds } from "../read.ts"

type Head = Pick<RunState, "id" | "parent" | "cause">

/** The run a chain began with. The second run of a chain names it as `run`, as every run of an earlier version did. */
export const chainOf = (run: Pick<RunState, "id" | "cause">): string => run.cause?.root ?? run.cause?.run ?? run.id

/** Who set a run off never changes, so the first line of a journal is read once. */
export class Chains {
  private root: string
  private runs?: Map<string, Set<string>>

  constructor(root: string) {
    this.root = root
  }

  /** A run that started while this is in use. A called run counts with its caller. */
  add(run: Head): void {
    if (!this.runs || run.parent) return
    const chain = chainOf(run)
    const held = this.runs.get(chain)
    if (held) held.add(run.id)
    else this.runs.set(chain, new Set([run.id]))
  }

  of(chain: string): Iterable<string> {
    if (!this.runs) {
      this.runs = new Map()
      for (const id of runIds(this.root)) {
        try {
          const text = readFileSync(journalPath(this.root, id), "utf8")
          const { data } = JSON.parse(text.slice(0, text.indexOf("\n"))) as FlowEvent
          this.add({ id, parent: data.parent as Head["parent"], cause: data.cause as Head["cause"] })
        } catch { /* a broken journal is reported by doctor */ }
      }
    }
    return this.runs.get(chain) ?? []
  }
}
