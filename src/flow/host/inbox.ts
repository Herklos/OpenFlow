// Gesture files in .flows/inbox/. This is a trust boundary: whatever is in the folder is checked before it is applied.
import { randomBytes } from "node:crypto"
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Applied } from "../run/index.ts"
import { newRunId } from "../run/live.ts"
import { isEvalGesture, readEvalGesture } from "../evals/gesture.ts"
import type { EvalGesture } from "../evals/types.ts"
import type { Gesture } from "../types.ts"

/** What the inbox takes: the engine's gestures, and those the host handles itself. */
export type HostGesture = Gesture | EvalGesture

// A webhook body of 1 MB, escaped again as inputs.
export const MAX_BYTES = 4 * 1024 * 1024
const RESULT_TTL_MS = 60 * 60 * 1000
const REJECTED_TTL_MS = 7 * 24 * 60 * 60 * 1000
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/

export const inboxDir = (root: string) => join(root, ".flows", "inbox")
export const resultsDir = (root: string) => join(inboxDir(root), "results")
export const rejectedDir = (root: string) => join(inboxDir(root), "rejected")

/** Whoever sends a start names its run before the engine has seen it, so nothing can be asked whether the id is free: eight digits, where four gave two of a burst the same one, and the second was taken for the first sent again. */
export const newId = (now: Date = new Date()) => newRunId(now, randomBytes(4).toString("hex"))

function publish(dir: string, name: string, text: string) {
  mkdirSync(dir, { recursive: true })
  const temp = join(dir, `.${name}.${process.pid}.tmp`)
  writeFileSync(temp, text, { flag: "wx" })
  renameSync(temp, join(dir, name))
}

export function writeGesture(root: string, gesture: HostGesture): string {
  const name = `${Date.now()}-${randomBytes(4).toString("hex")}.json`
  publish(inboxDir(root), name, JSON.stringify(gesture))
  return name
}

/** A `start` without a run id gets one here, so the sender can follow it. */
export function sendGesture(root: string, gesture: HostGesture): { id: string; run?: string } {
  const sent = gesture.type === "start" && !gesture.run ? { ...gesture, run: newId() } : gesture
  const id = writeGesture(root, sent).slice(0, -".json".length)
  return "run" in sent && sent.run !== undefined ? { id, run: sent.run } : { id }
}

const readResult = (root: string, id: string): Applied | undefined => {
  try { return JSON.parse(readFileSync(join(resultsDir(root), `${id}.json`), "utf8")) as Applied } catch { return undefined }
}

/** The host's answer, or undefined when none came in time. */
export async function gestureResult(root: string, id: string, timeoutMs: number): Promise<Applied | undefined> {
  if (!ID.test(id)) throw new Error(`not a gesture id: ${id}`)
  const end = Date.now() + timeoutMs
  for (;;) {
    const found = readResult(root, id)
    if (found || Date.now() >= end) return found
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

type Kind = "string" | "text" | "run" | "count" | "map" | "trigger" | "flag" | "action" | "body" | "rows" | "names" | "moves" | "phone"
const SHAPES: Record<string, { required: Record<string, Kind>; optional: Record<string, Kind> }> = {
  start: { required: { flow: "string", inputs: "map" }, optional: { run: "run", title: "string", trigger: "trigger", by: "string" } },
  decide: { required: { run: "run", node: "string", choice: "string" }, optional: { index: "count", visit: "count", note: "text", fields: "map", by: "string", since: "string", all: "flag", phone: "phone" } },
  forget: { required: { id: "string" }, optional: { plan: "string", cases: "flag", cancel: "flag", linked: "flag" } },
  merge: { required: { keep: "string", gone: "string", plan: "string" }, optional: {} },
  distinct: { required: { a: "string", b: "string" }, optional: {} },
  eval_add: { required: { run: "run", node: "string" }, optional: { eval: "string", omit: "names" } },
  say: { required: { run: "run", node: "string", text: "text" }, optional: { index: "count", by: "string" } },
  cancel: { required: { run: "run" }, optional: { note: "text", by: "string" } },
  pause: { required: { run: "run" }, optional: { by: "string" } },
  resume: { required: { run: "run" }, optional: { by: "string" } },
  retry: { required: { run: "run" }, optional: { node: "string", all: "flag", resend: "flag", accept: "flag", by: "string" } },
  import: { required: { kind: "string", rows: "rows" }, optional: { key: "string", skip_invalid: "flag", delimiter: "string", by: "string" } },
  kind: { required: { kind: "string", source: "body" }, optional: { base: "string", moves: "moves" } },
  record: { required: { action: "action", kind: "string" }, optional: { id: "string", title: "string", status: "string", fields: "map", body: "body", text: "text", base: "string", by: "string" } },
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

const CHECKS: Record<Kind, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string" && v.length > 0 && v.length <= 500,
  text: (v) => typeof v === "string" && v.length <= 20_000,
  run: (v) => typeof v === "string" && ID.test(v),
  count: (v) => Number.isSafeInteger(v) && (v as number) >= 0,
  map: isMap,
  flag: (v) => typeof v === "boolean",
  phone: (v) => isMap(v) && Object.keys(v).length === 2 && CHECKS.string(v.id) && CHECKS.string(v.name),
  trigger: (v) => v === "manual" || v === "agent" || v === "webhook",
  action: (v) => v === "create" || v === "update" || v === "delete" || v === "note",
  body: (v) => typeof v === "string" && v.length <= 200_000,
  names: (v) => Array.isArray(v) && v.length <= 100 && v.every((name) => typeof name === "string" && name.length <= 100),
  moves: (v) => isMap(v) && Object.entries(v).every(([key, map]) => (key === "statuses" || key === "fields") && isMap(map) && Object.values(map).every((to) => typeof to === "string" && to.length <= 64)),
  rows: (v) => Array.isArray(v) && v.length <= 5000 && v.every((row) => isMap(row) && Number.isSafeInteger(row.row) && isMap(row.values)),
}

export function checkGesture(value: unknown): { gesture: HostGesture } | { reason: string } {
  if (!isMap(value)) return { reason: "not a JSON object" }
  if (isEvalGesture(value.type)) return readEvalGesture(value)
  const type = value.type
  if (typeof type !== "string" || !Object.hasOwn(SHAPES, type)) return { reason: "unknown gesture type" }
  const { required, optional } = SHAPES[type]!
  for (const key of Object.keys(required)) if (!Object.hasOwn(value, key)) return { reason: `${type}: ${key} is missing` }
  for (const [key, field] of Object.entries(value)) {
    if (key === "type") continue
    const kind = Object.hasOwn(required, key) ? required[key] : Object.hasOwn(optional, key) ? optional[key] : undefined
    if (!kind) return { reason: `${type}: unknown key ${JSON.stringify(key.slice(0, 50))}` }
    if (!CHECKS[kind](field)) return { reason: `${type}: bad ${key}` }
  }
  return { gesture: value as Gesture }
}

function reject(root: string, name: string, reason: string) {
  const dir = rejectedDir(root)
  mkdirSync(dir, { recursive: true })
  renameSync(join(inboxDir(root), name), join(dir, name))
  writeFileSync(join(dir, `${name}.reason`), `${reason}\n`)
}

function read(path: string): { gesture: HostGesture } | { reason: string } {
  const stat = lstatSync(path)
  if (!stat.isFile()) return { reason: "not a regular file" }
  if (stat.size > MAX_BYTES) return { reason: "file is too large" }
  let value: unknown
  try { value = JSON.parse(readFileSync(path, "utf8")) } catch { return { reason: "not JSON" } }
  return checkGesture(value)
}

const listed = (dir: string): string[] => {
  try { return readdirSync(dir).sort() } catch { return [] }
}

/**
 * Applies what waits, oldest first. The result is written before the gesture goes. A host that dies between the two
 * reads the gesture again: its id, kept with what it did, says that it is done.
 */
export async function drainInbox(root: string, apply: (gesture: HostGesture, sentAt: number, id: string) => Promise<Applied>, log: (line: string) => void): Promise<void> {
  for (const name of listed(inboxDir(root))) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue
    const path = join(inboxDir(root), name)
    const id = name.slice(0, -".json".length)
    try {
      if (!ID.test(id)) { reject(root, name, "bad file name"); continue }
      if (!readResult(root, id)) {
        const checked = read(path)
        if ("reason" in checked) {
          reject(root, name, checked.reason)
          log(`inbox: rejected ${name}: ${checked.reason}`)
          publish(resultsDir(root), name, JSON.stringify({ ok: false, error: "rejected", message: checked.reason }))
          continue
        }
        let result: Applied
        try { result = await apply(checked.gesture, Number.parseInt(name, 10), id) } catch (e) {
          result = { ok: false, error: "engine_error", message: (e as Error).message }
        }
        // The engine is closing: the gesture stays for the next host.
        if (!result.ok && result.error === "closed") return
        if (!result.ok) log(`inbox: ${checked.gesture.type} refused: ${result.message}`)
        publish(resultsDir(root), name, JSON.stringify(result))
      }
      rmSync(path, { force: true })
    } catch (e) {
      log(`inbox: ${name}: ${(e as Error).message}`)
    }
  }
}

export function pruneInbox(root: string, now: number) {
  for (const [dir, ttl] of [[resultsDir(root), RESULT_TTL_MS], [rejectedDir(root), REJECTED_TTL_MS]] as const) {
    for (const name of listed(dir)) {
      try {
        const path = join(dir, name)
        if (now - lstatSync(path).mtimeMs > ttl) rmSync(path, { force: true })
      } catch { /* already gone */ }
    }
  }
}
