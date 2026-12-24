// Quiet hours, digests and knowledge sources: what the page shows of config.yaml and what it sends back. Pure.
import type { DigestEntry, SaveConfigBody } from "../../../../../src/flow/web/contract.ts"
import type { KnowledgeSource } from "../../../../../src/flow/types.ts"
import { plainName } from "../../data/format.ts"

/** `8:00` as a time field takes it. */
export const clockText = (text: string): string => (/^\d:/.test(text.trim()) ? `0${text.trim()}` : text.trim())

export function quietTimes(quiet: string | null): { from: string; to: string } {
  const [from = "22:00", to = "07:00"] = quiet?.split("-") ?? []
  return { from: clockText(from), to: clockText(to) }
}

export function quietError(from: string, to: string): string {
  if (!from || !to) return "Enter both times."
  return from === to ? "The two times must differ." : ""
}

export type Sent = NonNullable<SaveConfigBody["notify"]>
/** The entries the page may change: a command is only written by hand. */
export const sent = (notify: DigestEntry[]): Sent => notify.flatMap(({ on, at, url }) => (url === undefined ? [] : [{ on, at, url }]))

export function urlError(url: string, others: string[]): string {
  const text = url.trim()
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) return "Enter an address that starts with https://"
  return others.includes(text) ? "A digest already goes to this address." : ""
}

export type SourceType = "files" | "records" | "runs"
export type SourceDraft = { name: string; type: SourceType; paths: string; kind: string; where: string; fields: string[]; runs: string }

export const typeOf = (source: KnowledgeSource): SourceType => ("paths" in source ? "files" : "kind" in source ? "records" : "runs")

export function draftOf(name = "", source?: KnowledgeSource): SourceDraft {
  const empty = { name, type: source ? typeOf(source) : "files" as const, paths: "", kind: "", where: "", fields: [], runs: "" }
  if (!source) return empty
  if ("paths" in source) return { ...empty, paths: source.paths.join("\n") }
  return "kind" in source ? { ...empty, kind: source.kind, where: source.where ?? "", fields: source.fields ?? [] } : { ...empty, runs: source.runs }
}

export function sourceOf(draft: SourceDraft, taken: string[]): { source?: KnowledgeSource; errors: Partial<Record<keyof SourceDraft, string>> } {
  const errors: Partial<Record<keyof SourceDraft, string>> = {}
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(draft.name)) errors.name = "Use letters, digits, - and _"
  else if (taken.includes(draft.name)) errors.name = "This name is taken"
  const paths = draft.paths.split("\n").map((line) => line.trim()).filter(Boolean)
  if (draft.type === "files" && !paths.length) errors.paths = "Enter at least one"
  if (draft.type === "records" && !draft.kind) errors.kind = "Pick one"
  if (draft.type === "runs" && !draft.runs) errors.runs = "Pick one"
  if (Object.keys(errors).length) return { errors }
  if (draft.type === "files") return { source: { paths }, errors }
  if (draft.type === "runs") return { source: { runs: draft.runs }, errors }
  const where = draft.where.trim()
  return { source: { kind: draft.kind, ...(where ? { where } : {}), ...(draft.fields.length ? { fields: draft.fields } : {}) }, errors }
}

/** What a source reads, in one sentence. */
export function sourceText(source: KnowledgeSource, titles: { kinds: Record<string, string>; flows: Record<string, string | undefined> }): string {
  if ("paths" in source) return `Files: ${source.paths.join(", ")}`
  if ("runs" in source) return `What finished runs of ${titles.flows[source.runs] ?? source.runs} gave`
  const read = source.fields ? `, reading only ${source.fields.map((name) => (name === "body" ? "the text" : plainName(name).toLowerCase())).join(", ")}` : ""
  return `Records: ${titles.kinds[source.kind] ?? source.kind}${source.where ? ` where ${source.where}` : ""}${read}`
}
