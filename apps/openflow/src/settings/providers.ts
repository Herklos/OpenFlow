// What the providers list works out before it draws. Pure, so it is tested without a page.
import type { CatalogModel, CatalogProvider } from "../../../../src/flow/web/contract-settings.ts"
import { plural } from "../model/format.ts"

export function providerState(p: CatalogProvider): { word: string; mark: string } {
  if (p.suspended) return { word: "Stopped after errors", mark: "interrupted" }
  return p.signed_in ? { word: "Signed in", mark: "succeeded" } : { word: "Not signed in", mark: "pending" }
}

/** Signed in first, then those a flow uses, then by name. */
export function orderProviders(list: CatalogProvider[]): CatalogProvider[] {
  const rank = (p: CatalogProvider) => (p.signed_in ? 0 : 2) + (p.flows.length ? 0 : 1)
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** A long list opens on the providers that matter here. */
export const LONG_LIST = 8

export function shownProviders(list: CatalogProvider[], all: boolean, search: string): CatalogProvider[] {
  const ordered = orderProviders(list)
  if (list.length <= LONG_LIST) return ordered
  if (!all) return ordered.filter((p) => p.signed_in || p.flows.length || p.suspended)
  const needle = search.trim().toLowerCase()
  return needle ? ordered.filter((p) => `${p.name} ${p.id}`.toLowerCase().includes(needle)) : ordered
}

export const providerLine = (p: CatalogProvider): string =>
  `${plural(p.models.length, "model")}, ${p.flows.length ? `used by ${plural(p.flows.length, "flow")}` : "not used by any flow"}`

export function nextStep(p: CatalogProvider): { say: string; copy: string; label: string } {
  if (p.next?.env && !p.next.command) return { say: "Set this environment variable where openflow runs, then start openflow again.", copy: p.next.env, label: "the variable name" }
  const also = p.next?.env ? ` Or set the environment variable ${p.next.env}.` : ""
  return { say: `Run this command in a terminal to sign in.${also}`, copy: p.next?.command ?? "opencode auth login", label: "the command" }
}

export function findModels(models: CatalogModel[], search: string): CatalogModel[] {
  const needle = search.trim().toLowerCase()
  return needle ? models.filter((m) => `${m.name ?? ""} ${m.id}`.toLowerCase().includes(needle)) : models
}
