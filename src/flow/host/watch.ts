// Flow, git and files triggers. .flows/state/watch.json holds what was seen and what still has to be started.
import { readRun, type Applied } from "../run/index.ts"
import type { FilesTrigger, FlowTrigger, GitTrigger, Json, LoadedFlow, RunState } from "../types.ts"
import { matchRun, renderInputs, triggeredId } from "./flow-trigger.ts"
import { branchHead, currentBranch, movedPaths } from "./git-trigger.ts"
import { hasJournal, journalScanner, stateFile } from "./state.ts"
import { listFiles, settled, type Settling } from "./triggers/files.ts"
import { keepRefused } from "./triggers/refused.ts"

export type Firing = { flow: string; inputs: Record<string, Json>; run: string; trigger: "flow" | "git" | "files"; cause?: RunState["cause"] }
export type Fire = (firing: Firing) => Promise<Applied>

type Seen = { flow: string; since?: string; done?: Record<string, string>; heads?: Record<string, string>; moves?: number; files?: Record<string, string> }
type State = { triggers: Record<string, Seen>; pending: Record<string, Firing> }
type Watched = { key: string; flow: string } & ({ trigger: FlowTrigger } | { trigger: GitTrigger } | { trigger: FilesTrigger })

function watched(flows: LoadedFlow[]): Watched[] {
  const out: Watched[] = []
  const used = new Set<string>()
  for (const flow of flows) {
    for (const trigger of flow.def?.triggers ?? []) {
      if (trigger.type !== "flow" && trigger.type !== "git" && trigger.type !== "files") continue
      // By content, not position: reordering the list must not start the count again.
      const content = trigger.type === "flow" ? [trigger.flows, trigger.on, trigger.when] : trigger.type === "git" ? [trigger.branch, trigger.paths] : [trigger.paths, trigger.on]
      let key = `${trigger.type}:${flow.name}:${JSON.stringify(content)}`
      while (used.has(key)) key += "+"
      used.add(key)
      out.push({ key, flow: flow.name, trigger } as Watched)
    }
  }
  return out
}

export function createWatch(root: string, log: (line: string) => void) {
  const state = stateFile<State>(root, "watch.json", { triggers: {}, pending: {} })
  const { triggers, pending } = state.data
  const scanner = journalScanner(root, log)
  const reported = new Set<string>()
  let keys = ""

  const once = (line: string) => {
    if (!reported.has(line)) log(line)
    reported.add(line)
  }

  for (const seen of Object.values(triggers)) {
    for (const source of Object.keys(seen.done ?? {})) if (!hasJournal(root, source)) delete seen.done![source]
  }

  /** Records the baseline of triggers not seen before. Starts nothing. */
  function see(flows: LoadedFlow[], now: Date): Watched[] {
    const found = watched(flows)
    let changed = false
    // A flow that does not load keeps its entries: it is probably being edited.
    const valid = new Set(flows.filter((f) => f.def).map((f) => f.name))
    for (const [key, seen] of Object.entries(triggers)) {
      if (!valid.has(seen.flow) || found.some((w) => w.key === key)) continue
      delete triggers[key]
      changed = true
    }
    for (const { key, flow, trigger } of found) {
      if (triggers[key]) continue
      if (trigger.type === "flow") triggers[key] = { flow, since: now.toISOString(), done: {} }
      else if (trigger.type === "files") {
        const files = Object.fromEntries(listFiles(root, trigger.paths).map((file) => [file.path, file.signature]))
        triggers[key] = { flow, files, moves: 0 }
      } else {
        const branch = trigger.branch ?? currentBranch(root)
        const head = branch ? branchHead(root, branch) : undefined
        triggers[key] = { flow, heads: head ? { [branch!]: head } : {}, moves: 0 }
      }
      changed = true
    }
    if (changed) state.save()
    const next = found.map((w) => w.key).sort().join("\n")
    if (next !== keys) scanner.forget()
    keys = next
    return found
  }

  function afterRuns(found: Watched[], now: Date) {
    const flowTriggers = found.filter((w): w is Watched & { trigger: FlowTrigger } => w.trigger.type === "flow")
    if (!flowTriggers.length) return
    scanner.scan((id) => {
      const run = readRun(root, id)
      if (!run?.ended_at || run.parent) return
      let changed = false
      for (const { key, flow, trigger } of flowTriggers) {
        const seen = triggers[key]!
        if (seen.done![id] !== undefined) continue
        const match = matchRun(trigger, seen.since!, run, now)
        if (!match) continue
        const next = triggeredId(run.ended_at, key, id)
        seen.done![id] = next
        changed = true
        if ("refused" in match) {
          log(`trigger of ${flow}: ${match.inputs ? "refused " : ""}after ${id}: ${match.refused}`)
          if (match.inputs) keepRefused(root, { flow, inputs: match.inputs, why: match.refused, at: now.toISOString(), after: id })
        }
        else pending[next] = { flow, inputs: match.inputs, run: next, trigger: "flow", cause: match.cause }
      }
      if (changed) state.save()
    })
  }

  function afterMoves(found: Watched[], now: Date) {
    let current: { branch?: string } | undefined
    for (const { key, flow, trigger } of found) {
      if (trigger.type !== "git") continue
      const branch = trigger.branch ?? (current ??= { branch: currentBranch(root) }).branch
      const after = branch ? branchHead(root, branch) : undefined
      if (!branch || !after) continue
      const seen = triggers[key]!
      const before = seen.heads![branch]
      if (before === after) continue
      seen.heads![branch] = after
      // A branch met for the first time only records where it is.
      if (before !== undefined) {
        try {
          if (movedPaths(root, before, after, trigger.paths)) {
            seen.moves = (seen.moves ?? 0) + 1
            const run = triggeredId(now.toISOString(), key, branch, before, after, seen.moves)
            const inputs = renderInputs(trigger.inputs, { git: { branch, before, after } })
            pending[run] = { flow, inputs, run, trigger: "git" }
          }
        } catch (e) {
          once(`trigger of ${flow}: ${(e as Error).message}`)
        }
      }
      state.save()
    }
  }

  const settling = new Map<string, Settling>()

  function afterFiles(found: Watched[], now: Date) {
    for (const { key, flow, trigger } of found) {
      if (trigger.type !== "files") continue
      const seen = triggers[key]!
      if (!settling.has(key)) settling.set(key, new Map())
      try {
        const { ready, changed } = settled(root, trigger.paths, trigger.on === "changed", seen.files!, settling.get(key)!, now.getTime())
        for (const file of ready) {
          seen.moves = (seen.moves ?? 0) + 1
          const run = triggeredId(now.toISOString(), key, file.path, file.signature, seen.moves)
          try {
            pending[run] = { flow, inputs: renderInputs(trigger.inputs, { file: { path: file.path, name: file.name } }), run, trigger: "files" }
          } catch (e) {
            log(`trigger of ${flow}, ${file.path}: ${(e as Error).message}`)
          }
        }
        if (changed) state.save()
      } catch (e) {
        once(`trigger of ${flow}: ${(e as Error).message}`)
      }
    }
  }

  /** How many runs it asked for. Each is on disk as pending until the engine has answered. */
  async function fire(flows: LoadedFlow[], now: Date, start: Fire): Promise<number> {
    const found = see(flows, now)
    afterRuns(found, now)
    afterMoves(found, now)
    afterFiles(found, now)
    let fired = 0
    for (const [run, firing] of Object.entries(pending)) {
      let result: Applied
      try { result = await start(firing) } catch (e) { result = { ok: false, error: "engine_error", message: (e as Error).message } }
      if (!result.ok && result.error === "closed") break
      if (!result.ok) log(`trigger of ${firing.flow}: ${result.message}`)
      else fired++
      delete pending[run]
      state.save()
    }
    return fired
  }

  return { see: (flows: LoadedFlow[], now: Date) => void see(flows, now), fire }
}
