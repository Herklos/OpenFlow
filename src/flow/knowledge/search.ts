// The one way to ask the knowledge of a project: BM25 over the passages of the sources named.
import type { FlowsConfig } from "../types.ts"
import { updateIndex, type Stored } from "./index.ts"
import { KnowledgeError } from "./sources.ts"
import { queryTerms } from "./text.ts"

export const LIMIT = 5

export type Passage = { address: string; source: string; title: string; text: string; score: number }
/** `maxChars` bounds the text of all passages together; a single one that is longer is cut. */
export type Ask = { sources: string[]; query: string; limit?: number; maxChars?: number }
export type Found = { passages: Passage[]; warnings: string[] }

const K = 1.2
const B = 0.75

export function sourceOf(config: FlowsConfig, name: string) {
  const all = config.knowledge ?? {}
  if (Object.hasOwn(all, name)) return all[name]!
  const names = Object.keys(all)
  throw new KnowledgeError("unknown_source", `no knowledge source "${name}": ${names.length ? `the sources are ${names.join(", ")}` : "add one under `knowledge:` in .flows/config.yaml"}`)
}

function within(passages: Passage[], max: number): Passage[] {
  const out: Passage[] = []
  let left = max
  for (const passage of passages) {
    if (passage.text.length <= left) out.push(passage)
    else if (!out.length) out.push({ ...passage, text: `${passage.text.slice(0, left)}…` })
    else continue
    left -= out.at(-1)!.text.length
  }
  return out
}

/** Finds words, not meanings: a passage that says the same in other words is not found. */
export function searchKnowledge(root: string, config: FlowsConfig, ask: Ask): Found {
  const warnings: string[] = []
  const all: (Stored & { source: string })[] = []
  for (const name of new Set(ask.sources)) {
    const index = updateIndex(root, name, sourceOf(config, name))
    warnings.push(...index.skipped)
    for (const passage of index.passages) all.push({ ...passage, source: name })
  }
  const wanted = queryTerms(ask.query)
  if (!wanted.length || !all.length) return { passages: [], warnings }
  const mean = all.reduce((sum, p) => sum + p.n, 0) / all.length || 1
  const holds = (p: Stored, term: string) => Object.hasOwn(p.w, term)
  const weight = wanted.map((term) => {
    const found = all.reduce((count, p) => count + (holds(p, term) ? 1 : 0), 0)
    return Math.log(1 + (all.length - found + 0.5) / (found + 0.5))
  })
  const scored = all.flatMap((p) => {
    let score = 0
    wanted.forEach((term, i) => {
      if (holds(p, term)) score += (weight[i]! * p.w[term]! * (K + 1)) / (p.w[term]! + K * (1 - B + (B * p.n) / mean))
    })
    return score > 0 ? [{ address: p.a, source: p.source, title: p.h, text: p.t, score: Math.round(score * 1000) / 1000 }] : []
  })
  scored.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address))
  const top = scored.slice(0, ask.limit ?? LIMIT)
  return { passages: ask.maxChars === undefined ? top : within(top, ask.maxChars), warnings }
}
