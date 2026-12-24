import type { Problem } from "../../../../src/flow/types.ts"
export type PackNeed = { kind: "model" | "connection" | "secret" | "script"; name: string; ok: boolean; note: string }
export type PackRow = {
  name: string; title: string; description: string; field: string; version: string; installed?: string
  flows: { name: string; title?: string }[]; domains: { name: string; title?: string }[]; kinds: { name: string; title?: string }[]
  needs: PackNeed[]
}
export type PacksPayload = { packs: PackRow[]; problems?: Problem[] }
export type PackPlan = { name: string; files: { path: string; state: "new" | "same" | "changed" }[]; risks: string[] }
