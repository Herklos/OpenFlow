// Saving a flow file, validating one, and owner gestures handed to the host.
import { createHash, randomBytes } from "node:crypto"
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { commitWarnings, problemsOf } from "../def/auto/warnings.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { RECORD_ID } from "../records/fields.ts"
import { KIND_NAME } from "../records/kinds.ts"
import { gestureResult, hostStatus, sendGesture } from "../host/index.ts"
import type { Gesture, Json, LoadedFlow, Problem } from "../types.ts"
import type { GesturePayload } from "./contract.ts"
import { errorReply, HttpError, ok, type Reply } from "./http.ts"
import { FLOW_NAME, flowPath, RUN_ID } from "./reads.ts"

const RESULT_TIMEOUT_MS = 10_000
const CLICKS_MAX = 500

function parse(root: string, name: unknown, source: unknown): LoadedFlow {
  if (typeof name !== "string" || !FLOW_NAME.test(name)) throw new HttpError(400, "invalid_name", "A flow name is lower-case letters, digits, - and _, starting with a letter.")
  if (typeof source !== "string") throw new HttpError(400, "invalid_body", "`source` must be a string.")
  const { config } = loadConfig(root)
  const all = loadFlows(root, config, { name, source })
  const flow = all.find((f) => f.name === name)!
  const problems = [...problemsOf(root, flow, source), ...commitWarnings(root, all, flow)]
  return { ...flow, problems: [...problems, ...elsewhere(loadFlows(root, config), all, name)] }
}

/** Errors that saving this text would bring to other flows: warnings here, since this flow is not at fault. */
function elsewhere(before: LoadedFlow[], after: LoadedFlow[], name: string): Problem[] {
  return after.filter((flow) => flow.name !== name).flatMap((flow) => {
    const had = new Set(before.find((f) => f.name === flow.name)?.problems.map((p) => `${p.path}\0${p.message}`))
    return flow.problems.filter((p) => p.severity === "error" && !had.has(`${p.path}\0${p.message}`))
      .map((p): Problem => ({ path: "", message: `flow "${flow.name}" would be invalid: ${p.path}: ${p.message}`, severity: "warning" }))
  })
}

export const validate = (root: string, body: Record<string, unknown>): Reply => ok({ flow: parse(root, body.name, body.source) })

/** The file as it is on disk. Refuses links, which could lead a write out of the project. */
function current(root: string, path: string): string | undefined {
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  if (realpathSync(dir) !== join(realpathSync(root), ".flows", "flows")) throw new HttpError(400, "invalid_path", ".flows/flows leads outside the project.")
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(path) } catch { return }
  if (!stat.isFile()) throw new HttpError(400, "invalid_path", "The flow file is not a regular file.")
  return readFileSync(path, "utf8")
}

export function saveFlow(root: string, name: string, body: Record<string, unknown>): Reply {
  const flow = parse(root, name, body.source)
  const path = flowPath(root, name)
  const before = current(root, path)
  const base = body.base_hash
  if (base !== undefined && typeof base !== "string") throw new HttpError(400, "invalid_body", "`base_hash` must be a string.")
  const hash = before === undefined ? undefined : createHash("sha256").update(before).digest("hex")
  if (hash !== base) {
    throw new HttpError(409, "flow_changed", before === undefined ? "The file was removed since you opened it." : "The file changed since you opened it.", { next: "Load the new version, then save again." })
  }
  if (!flow.def || flow.problems.some((p) => p.severity === "error")) {
    throw new HttpError(422, "invalid_flow", "The flow has errors and was not saved.", { problems: flow.problems })
  }
  const temp = join(dirname(path), `.${name}.${randomBytes(6).toString("hex")}.tmp`)
  try {
    writeFileSync(temp, body.source as string, { flag: "wx" })
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
  return ok({ flow })
}

const bad = (message: string) => new HttpError(400, "invalid_gesture", message)

/** A clean copy of the gesture: only known keys, checked types, and `by` set here. */
export function readGesture(value: unknown): Gesture {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad("`gesture` must be an object.")
  const g = value as Record<string, unknown>
  // The same limits the host applies to the inbox, so nothing is accepted here and rejected there.
  const text = (key: string, pattern?: RegExp, max = 500): string => {
    const v = g[key]
    if (typeof v !== "string" || !v || v.length > max || (pattern && !pattern.test(v))) throw bad(`\`${key}\` is missing or not valid.`)
    return v
  }
  const optional = (key: string, pattern?: RegExp, max?: number) => (g[key] === undefined || g[key] === "" ? undefined : text(key, pattern, max))
  const whole = (key: string) => {
    const v = g[key]
    if (v === undefined) return
    if (!Number.isSafeInteger(v) || (v as number) < 0) throw bad(`\`${key}\` must be a whole number.`)
    return v as number
  }
  const map = (key: string) => {
    const v = g[key]
    if (v === undefined) return
    if (!v || typeof v !== "object" || Array.isArray(v)) throw bad(`\`${key}\` must be an object.`)
    return v as Record<string, Json>
  }
  const node = /^[a-z][a-z0-9_-]*$/
  if (g.type === "record") {
    const action = text("action", /^(create|update|delete)$/) as "create" | "update" | "delete"
    // An empty body is a change too, so it is not read as an absent one.
    const body = g.body === "" ? "" : optional("body", undefined, 200_000)
    return { type: "record", action, kind: text("kind", KIND_NAME), id: optional("id", RECORD_ID), title: optional("title"), status: optional("status"), fields: map("fields"), body, base: optional("base") }
  }
  if (g.type === "start") return { type: "start", flow: text("flow", FLOW_NAME), inputs: map("inputs") ?? {}, run: optional("run", RUN_ID), title: optional("title"), trigger: "manual" }
  const run = text("run", RUN_ID)
  if (g.type === "decide") return { type: "decide", run, node: text("node", node), index: whole("index"), visit: whole("visit"), choice: text("choice"), note: optional("note", undefined, 20_000), fields: map("fields"), by: "you" }
  if (g.type === "cancel") return { type: "cancel", run, note: optional("note", undefined, 20_000) }
  if (g.type === "pause" || g.type === "resume") return { type: g.type, run }
  if (g.type === "retry") return { type: "retry", run, node: optional("node", node) }
  throw bad("Unknown gesture type.")
}

const STATUS: Record<string, number> = {
  unknown_run: 404, unknown_flow: 404, unknown_node: 404,
  finished: 409, stale: 409, not_finished: 409, child_run: 409, run_exists: 409, not_reached: 409,
  invalid_flow: 422, invalid_inputs: 422, invalid_choice: 422, invalid_fields: 422, invalid_run: 422, no_node: 422,
  unknown_record: 404, unknown_kind: 404, conflict: 409, linked: 409,
  invalid_kind: 422, invalid_record: 422, missing_link: 422, unsafe_path: 422,
  closed: 503,
}

async function apply(root: string, gesture: Gesture): Promise<Reply> {
  const sent = await sendGesture(root, gesture)
  const run = gesture.type === "start" ? sent.run : undefined
  const queued: GesturePayload = { ok: true, queued: true, run }
  if (!(await hostStatus(root)).running) return ok(queued)
  const result = await gestureResult(root, sent.id, RESULT_TIMEOUT_MS)
  if (!result) return ok(queued)
  if (!result.ok) throw new HttpError(STATUS[result.error] ?? 400, result.error, result.message)
  return ok({ ok: true, queued: false, run: gesture.type === "start" ? result.run ?? run : undefined, data: result.data } satisfies GesturePayload)
}

/** A repeated click_id gets the first answer instead of a second gesture. */
export function createGestures(root: string) {
  const clicks = new Map<string, { gesture: string; reply: Promise<Reply> }>()
  return async (body: Record<string, unknown>): Promise<Reply> => {
    const gesture = readGesture(body.gesture)
    const click = body.click_id
    if (click === undefined) return apply(root, gesture)
    if (typeof click !== "string" || !/^[\x21-\x7e]{1,64}$/.test(click)) throw bad("`click_id` is not valid.")
    const text = JSON.stringify(gesture)
    const seen = clicks.get(click)
    if (seen) {
      if (seen.gesture !== text) throw new HttpError(409, "click_reused", "This click_id was used for another gesture.")
      return seen.reply
    }
    const reply = apply(root, gesture).catch((e) => {
      if (e instanceof HttpError) return errorReply(e)
      clicks.delete(click)
      throw e
    })
    clicks.set(click, { gesture: text, reply })
    if (clicks.size > CLICKS_MAX) clicks.delete(clicks.keys().next().value!)
    return reply
  }
}
