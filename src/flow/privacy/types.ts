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
  /** The run to cancel so that this one ends: itself, or the outermost run above it that is going. */
  cancel?: string
  /** It sent something to the outside. */
  sent: boolean
  damaged?: boolean
}

export type Plan = {
  id: string
  kind: string
  title: string
  /** What is searched for, with what it is called. A `weak` value empties and cleans nothing by itself. */
  values: { label: string; text: string; weak?: boolean }[]
  /** Fields whose value is too short to search for. */
  short: string[]
  history: number
  /** With `--linked`: the records that link to it and are forgotten with it. */
  also?: { id: string; kind: string; title: string }[]
  runs: RunHit[]
  /** Removed or emptied: state of flows, indexes, logs, waiting gestures, evaluation results. */
  stores: FileHit[]
  links: { id: string; field: string; required: boolean }[]
  /** Evaluation cases that hold a value. Removed only when the gesture says `cases: true`. */
  cases: CaseHit[]
  /** Holding a value and left as they are: other records and files of the project. */
  kept: FileHit[]
  /** Found by weak values only, such as a title nobody marked as personal: runs and files that may mention it, left alone. */
  may: FileHit[]
  /** The runs `--cancel` cancels before anything is taken. */
  cancels: string[]
  tracked: boolean
}

export type About = {
  text: string
  records: { id: string; kind: string; title: string; status: string; fields: Record<string, Json>; body: string; personal: string[]; history: unknown[] }[]
  runs: { id: string; flow: string; says: string[]; files: string[] }[]
  /** Files a knowledge source reads, and the indexes made of them. */
  knowledge: string[]
  /** Evaluation cases, and the results of evaluations. */
  evals: string[]
  /** The other files of the project. */
  files: string[]
}

/** GET /api/flow/privacy */
export type PrivacyPayload = { due: Due[] }
/** GET /api/flow/records/:id/forget. Send `plan` back in the `forget` gesture: a plan that changed is refused. */
export type ForgetPlanPayload = Plan & { plan: string; unreachable: string[]; blocked?: string }
/** GET /api/flow/privacy/about?q= */
export type AboutPayload = About
