// Finding a value of a person in text: whole words only, so that "Ann" does not match "Annual".
import { createHash } from "node:crypto"
import type { Json } from "../types.ts"

/** A `weak` value only says where the person may be mentioned: what holds nothing else is left alone. */
export type Needle = { label: string; text: string; re: RegExp; weak?: boolean }

export const MIN_CHARS = 3
const MIN_DIGITS = 6

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")

/** Undefined for a value too short to search for without taking half the project with it. */
export function needle(label: string, value: unknown): Needle | undefined {
  // History cuts long values and ends them in an ellipsis.
  const text = typeof value === "number" ? (String(value).replace(/\D/g, "").length >= MIN_DIGITS ? String(value) : "") : typeof value === "string" ? value.replace(/…$/, "").trim() : ""
  if (text.length < MIN_CHARS) return
  const start = /^[\p{L}\p{N}]/u.test(text) ? "(?<![\\p{L}\\p{N}])" : ""
  const end = /[\p{L}\p{N}]$/u.test(text) && !value?.toString().endsWith("…") ? "(?![\\p{L}\\p{N}])" : ""
  return { label, text, re: new RegExp(`${start}${escaped(text)}${end}`, "giu") }
}

/** Every text and number in a value, keys of maps included. */
export function* strings(value: unknown): Generator<string> {
  if (typeof value === "string") yield value
  else if (typeof value === "number") yield String(value)
  else if (Array.isArray(value)) for (const item of value) yield* strings(item)
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      yield key
      yield* strings(item)
    }
  }
}

export const found = (needles: Needle[], text: string): Needle[] => needles.filter((n) => {
  n.re.lastIndex = 0
  return n.re.test(text)
})

export function foundIn(needles: Needle[], value: unknown, into = new Set<string>()): Set<string> {
  for (const text of strings(value)) for (const n of found(needles, text)) into.add(n.label)
  return into
}

export const replaced = (needles: Needle[], text: string, by: string) => [...needles].sort((a, b) => b.text.length - a.text.length).reduce((out, n) => out.replace(n.re, by), text)

export function scrubbed(needles: Needle[], value: Json, by: string): Json {
  if (typeof value === "string") return replaced(needles, value, by)
  if (typeof value === "number") return found(needles, String(value)).length ? by : value
  if (Array.isArray(value)) return value.map((item) => scrubbed(needles, item, by))
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [replaced(needles, key, by), scrubbed(needles, item, by)]))
  return value
}

/** What stands for a key of a poll that held a person: the item is still known as seen. */
export const hiddenKey = (key: string) => `sha256:${createHash("sha256").update(key).digest("hex")}`
