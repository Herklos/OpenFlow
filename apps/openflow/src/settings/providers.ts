// What the providers list works out before it draws. Pure, so it is tested without a page.
import type { ProvidersPayload, SuspendedProvider } from "../../../../src/flow/web/contract.ts"
import { plural } from "../model/format.ts"

export type Offer = ProvidersPayload["offered"][number]
export type OfferedModel = Offer["models"][number]

/** A key that is set may still be refused: what the last call met counts for more than being signed in. */
export function providerState(p: Offer, stopped?: Pick<SuspendedProvider, "code">): { word: string; mark: string } {
  if (stopped) return { word: stopped.code === "auth" ? "Sign-in refused" : stopped.code === "quota" ? "Limit reached" : "Stopped", mark: "failed" }
  return p.signed_in ? { word: "Signed in", mark: "succeeded" } : { word: "Not signed in", mark: "pending" }
}

/** Signed in first, then those a flow uses, then by name. */
export function orderProviders(list: Offer[]): Offer[] {
  const rank = (p: Offer) => (p.signed_in ? 0 : 2) + (p.flows.length ? 0 : 1)
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** A long list opens on the providers that matter here. */
export const LONG_LIST = 8

export function shownProviders(list: Offer[], all: boolean, search: string): Offer[] {
  const ordered = orderProviders(list)
  if (list.length <= LONG_LIST) return ordered
  if (!all) return ordered.filter((p) => p.signed_in || p.flows.length)
  const needle = search.trim().toLowerCase()
  return needle ? ordered.filter((p) => `${p.name} ${p.id}`.toLowerCase().includes(needle)) : ordered
}

export const providerLine = (p: Offer): string =>
  `${plural(p.models.length, "model")}, ${p.flows.length ? `used by ${plural(p.flows.length, "flow")}` : "not used by any flow"}`

/** The server says it in one sentence, as the command line does. A command or a variable in it is made easy to copy. */
export function nextStep(p: Offer): { say: string; copy?: string; label: string } {
  const text = p.next ?? ""
  const command = /^opencode auth login \S+?(?=,|$)/.exec(text)?.[0]
  const variable = /\bset ([A-Z][A-Z0-9_]*) in the environment/.exec(text)?.[1]
  if (command) return { say: `Run this command in a terminal to sign in.${variable ? ` Or set ${variable} in the environment of openflow and start it again.` : ""}`, copy: command, label: "the command" }
  if (variable) return { say: "Set this environment variable where openflow runs, then start openflow again.", copy: variable, label: "the variable name" }
  return { say: text ? `${text[0]!.toUpperCase()}${text.slice(1)}.` : "Sign in to it with opencode.", label: "" }
}

export function findModels(models: OfferedModel[], search: string): OfferedModel[] {
  const needle = search.trim().toLowerCase()
  return needle ? models.filter((m) => m.ref.toLowerCase().includes(needle)) : models
}
