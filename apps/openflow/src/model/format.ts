import type { Usage } from "../../../../src/flow/types.ts"

export function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ""
  if (ms < 1000) return `${Math.round(ms)}ms`
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
  return `${Math.floor(h / 24)}d`
}

export function elapsed(start: string | undefined, end: string | undefined, now: number): string {
  if (!start) return ""
  return duration((end ? Date.parse(end) : now) - Date.parse(start))
}

export function ago(iso: string | undefined, now: number): string {
  if (!iso) return ""
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms)) return ""
  if (ms < 60_000) return "just now"
  return `${duration(ms).split(" ")[0]} ago`
}

export function usageText(usage: Usage | undefined): string {
  if (!usage) return ""
  const parts: string[] = []
  if (usage.input_tokens !== undefined) parts.push(`${usage.input_tokens.toLocaleString("en-US")} tokens in`)
  if (usage.output_tokens !== undefined) parts.push(`${usage.output_tokens.toLocaleString("en-US")} out`)
  if (usage.cost_usd !== undefined) parts.push(!usage.cost_usd && (usage.input_tokens || usage.output_tokens) ? "no price known" : `$${usage.cost_usd.toFixed(usage.cost_usd < 1 ? 3 : 2)}`)
  if (usage.estimated_usd) parts.push(`$${usage.estimated_usd.toFixed(usage.estimated_usd < 1 ? 3 : 2)} of it estimated`)
  return parts.join(", ")
}

export function pretty(value: unknown): string {
  if (typeof value === "string") return value
  return JSON.stringify(value, null, 2) ?? "null"
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
