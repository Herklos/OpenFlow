// Model providers that are not used until a person has seen to them. Kept in .flows/state/suspended.json,
// read on every question so that `openflow providers resume` in another process counts at once.
import { stateFile } from "../../host/state.ts"

export type Suspension = { provider: string; since: string; code: string; message: string; /** The first run that paused for it, which carries the question. */ run?: string }
type State = { failures: Record<string, number>; suspended: Record<string, Suspension> }

const STRIKES = 3
const open = (root: string) => stateFile<State>(root, "suspended.json", { failures: {}, suspended: {} })

/** The model provider of a reference such as `xai/grok-4`; a bare model belongs to the node's provider. */
export function providerOf(model: string | undefined, fallback: string): string {
  const at = model?.indexOf("/") ?? -1
  return at > 0 ? model!.slice(0, at) : fallback
}

export function list(root: string): Suspension[] {
  return Object.values(open(root).data.suspended).sort((a, b) => a.since.localeCompare(b.since))
}

export const isSuspended = (root: string, provider: string): boolean => Object.hasOwn(open(root).data.suspended, provider)

/** True when there was something to lift. The host lets the runs that waited go on. */
export function resume(root: string, provider: string): boolean {
  const file = open(root)
  const was = Object.hasOwn(file.data.suspended, provider)
  delete file.data.suspended[provider]
  delete file.data.failures[provider]
  if (was) file.save()
  return was
}

/** Counts sign-in (`auth`) and account or quota (`quota`) errors. A sign-in that is needed suspends at once. */
export function strike(root: string, provider: string, error: { code: string; message: string }, now: Date): void {
  if (error.code !== "auth" && error.code !== "quota") return
  const file = open(root)
  if (Object.hasOwn(file.data.suspended, provider)) return
  const count = (file.data.failures[provider] ?? 0) + 1
  file.data.failures[provider] = count
  if (error.code === "auth" || count >= STRIKES) file.data.suspended[provider] = { provider, since: now.toISOString(), code: error.code, message: error.message }
  file.save()
}

export function succeeded(root: string, provider: string): void {
  const file = open(root)
  if (!file.data.failures[provider]) return
  delete file.data.failures[provider]
  file.save()
}

/** Notes `run` as the one that asks, unless another already does. True for that one. */
export function claim(root: string, provider: string, run: string): boolean {
  const file = open(root)
  const found = file.data.suspended[provider]
  if (!found || found.run) return false
  found.run = run
  file.save()
  return true
}
