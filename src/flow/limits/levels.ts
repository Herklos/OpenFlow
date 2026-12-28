// The four levels a cap can be set at, and which attempts count at each.
import type { Caps } from "./caps.ts"

export type LevelKind = "all" | "provider" | "domain" | "flow"
/** `key` is what a journal stores: `all`, `provider:xai`, `domain:ops`, `flow:build`. */
export type Level = { key: string; kind: LevelKind; name: string; cap?: number }
/** `flows`: the flow of the run and of every run above it. */
export type Counted = { flows: string[]; provider: string }

export const keyOf = (kind: LevelKind, name: string) => (kind === "all" ? "all" : `${kind}:${name}`)
const level = (kind: LevelKind, name: string, cap?: number): Level => ({ key: keyOf(kind, name), kind, name, cap })

/** Every level an attempt counts in, each once. */
export function levelsOf(caps: Caps, attempt: Counted): Level[] {
  const flows = [...new Set(attempt.flows)]
  return [
    level("all", "", caps.day),
    level("provider", attempt.provider, caps.providers[attempt.provider]),
    ...caps.domains.filter((d) => d.flows.some((f) => flows.includes(f))).map((d) => level("domain", d.name, d.cap)),
    ...flows.map((f) => level("flow", f, caps.flows[f])),
  ]
}

export function counts(caps: Caps, at: { kind: LevelKind; name: string }, attempt: Counted): boolean {
  if (at.kind === "all") return true
  if (at.kind === "provider") return attempt.provider === at.name
  if (at.kind === "flow") return attempt.flows.includes(at.name)
  return !!caps.domains.find((d) => d.name === at.name)?.flows.some((f) => attempt.flows.includes(f))
}

/** Whether a level is the business of someone who hears of these flows only: a cap on everything or a provider holds them too. */
export const concerns = (caps: Caps, at: { kind: LevelKind; name: string }, flows: string[] | undefined): boolean =>
  !flows || at.kind === "all" || at.kind === "provider" || flows.some((f) => counts(caps, at, { flows: [f], provider: "" }))

export const describe = (at: { kind: LevelKind; name: string }): string =>
  at.kind === "all" ? "the daily limit" : `the daily limit of ${at.kind} ${at.name}`
