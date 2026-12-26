// What the privacy commands and the page are told. Types only: the web contract re-exports them.
import type { Json } from "../types.ts"

export type Due = {
  id: string; kind: string; title: string; since: string; due: string
  /** In words: what `keep_for` counts from and how long it is. */
  why: string
}

export type FileHit = { path: string; labels: string[] }

export type CaseHit = { path: string; cases: string[] }

export type RunHit = {
  id: string
  flow: string
  labels: string[]
  /** Not ended: nothing may be taken from it. */
  going: boolean
  /** It sent something to the outside. */
  sent: boolean
  damaged?: boolean
}

export type Plan = {
  id: string
  kind: string
  title: string
  /** What is searched for, with what it is called. */
  values: { label: string; text: string }[]
  /** Fields whose value is too short to search for. */
  short: string[]
  history: number
  runs: RunHit[]
  /** Removed or emptied: state of flows, indexes, logs, waiting gestures, evaluation results. */
  stores: FileHit[]
  links: { id: string; field: string; required: boolean }[]
  /** Evaluation cases that hold a value. Removed only when the gesture says `cases: true`. */
  cases: CaseHit[]
  /** Holding a value and left as they are: other records and files of the project. */
  kept: FileHit[]
  tracked: boolean
}

export type About = {
  text: string
  records: { id: string; kind: string; title: string; status: string; fields: Record<string, Json>; body: string; personal: string[]; history: unknown[] }[]
  runs: { id: string; flow: string; says: string[]; files: string[] }[]
  files: string[]
}

/** GET /api/flow/privacy */
export type PrivacyPayload = { due: Due[] }
/** GET /api/flow/records/:id/forget. Send `plan` back in the `forget` gesture: a plan that changed is refused. */
export type ForgetPlanPayload = Plan & { plan: string; unreachable: string[]; blocked?: string }
/** GET /api/flow/privacy/about?q= */
export type AboutPayload = About
