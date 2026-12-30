// Saving flow and domain files, validating them, and owner gestures handed to the host.
import { createHash, randomBytes } from "node:crypto"
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { commitWarnings, problemsOf } from "../def/auto/warnings.ts"
import { checkInputs, loadConfig, loadFlow, loadFlows, parseDomain } from "../def/index.ts"
import { RECORD_ID } from "../records/fields.ts"
import { notOffered } from "../records/inputs.ts"
import { KIND_NAME } from "../records/kinds.ts"
import { refused } from "../people/may.ts"
import { readNeeds, readRun } from "../run/index.ts"
import { resendMessage, resends, retryPlan } from "../run/items/resend.ts"
import { isEvalGesture, readEvalGesture } from "../evals/gesture.ts"
import { gestureResult, hostStatus, sendGesture } from "../host/index.ts"
import type { HostGesture } from "../host/inbox.ts"
import { domainSummary } from "../screens/index.ts"
import type { Json, LoadedFlow, Problem } from "../types.ts"
import type { GesturePayload, SaveDomainPayload, ValidateDomainPayload } from "./contract.ts"
import { errorReply, HttpError, ok, type Reply } from "./http.ts"
import { FLOW_NAME, flowPath, RUN_ID, screens, type ReadContext } from "./reads.ts"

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

/** The file as it is on disk; creates its folder. Refuses links, which could lead a write out of the project. */
export function current(root: string, path: string, folder: "flows" | "domains" | ""): string | undefined {
  const dir = dirname(path)
  const escaped = new HttpError(400, "invalid_path", `.flows/${folder} leads outside the project.`)
  try { mkdirSync(dir, { recursive: true }) } catch { throw escaped }
  if (realpathSync(dir) !== join(realpathSync(root), ".flows", folder)) throw escaped
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(path) } catch { return }
  if (!stat.isFile()) throw new HttpError(400, "invalid_path", "The file is not a regular file.")
  return readFileSync(path, "utf8")
}

export const digest = (text: string) => createHash("sha256").update(text).digest("hex")

/** Throws unless the file is still the one the editor loaded. */
function unchanged(root: string, path: string, folder: "flows" | "domains", base: unknown, code: string): void {
  const before = current(root, path, folder)
  if (base !== undefined && typeof base !== "string") throw new HttpError(400, "invalid_body", "`base_hash` must be a string.")
  if ((before === undefined ? undefined : digest(before)) !== base) {
    throw new HttpError(409, code, before === undefined ? "The file was removed since you opened it." : "The file changed since you opened it.", { next: "Load the new version, then save again." })
  }
}

/** Written beside the file and renamed over it, so a reader never sees half of it. */
export function replace(path: string, name: string, source: string): void {
  const temp = join(dirname(path), `.${name}.${randomBytes(6).toString("hex")}.tmp`)
  try {
    writeFileSync(temp, source, { flag: "wx" })
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

export function saveFlow(root: string, name: string, body: Record<string, unknown>): Reply {
  const flow = parse(root, name, body.source)
  const path = flowPath(root, name)
  unchanged(root, path, "flows", body.base_hash, "flow_changed")
  if (!flow.def || flow.problems.some((p) => p.severity === "error")) {
    throw new HttpError(422, "invalid_flow", "The flow has errors and was not saved.", { problems: flow.problems })
  }
  replace(path, name, body.source as string)
  return ok({ flow })
}

/** The unsaved text of a domain, as the screens would read it. */
function domainDraft(ctx: ReadContext, name: string, source: unknown) {
  if (!FLOW_NAME.test(name)) throw new HttpError(400, "invalid_name", "A domain name is lower-case letters, digits, - and _, starting with a letter.")
  if (typeof source !== "string") throw new HttpError(400, "invalid_body", "`source` must be a string.")
  const data = screens(ctx)
  const domain = parseDomain(source, name, data.flows)
  return { source, domain, summary: domainSummary(data, domain) }
}

export const validateDomain = (ctx: ReadContext, name: string, body: Record<string, unknown>): Reply =>
  ok({ domain: domainDraft(ctx, name, body.source).summary } satisfies ValidateDomainPayload)

export function saveDomain(ctx: ReadContext, name: string, body: Record<string, unknown>): Reply {
  const { source, domain, summary } = domainDraft(ctx, name, body.source)
  const path = join(ctx.root, ".flows", "domains", `${name}.yaml`)
  unchanged(ctx.root, path, "domains", body.base_hash, "domain_changed")
  if (!domain.def) throw new HttpError(422, "invalid_domain", "The domain has errors and was not saved.", { problems: domain.problems })
  replace(path, name, source)
  return ok({ domain: summary, hash: domain.hash } satisfies SaveDomainPayload)
}

const bad = (message: string) => new HttpError(400, "invalid_gesture", message)

/** A clean copy of the gesture: only known keys, checked types, and `by` set here to who is signed in. */
export function readGesture(value: unknown, person?: string): HostGesture {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad("`gesture` must be an object.")
  const g = value as Record<string, unknown>
  if (isEvalGesture(g.type)) {
    const read = readEvalGesture(g)
    if ("reason" in read) throw bad(`${read.reason}.`)
    return read.gesture
  }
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
  const by = person === undefined ? {} : { by: person }
  if (g.type === "forget") {
    if (g.cases !== undefined && typeof g.cases !== "boolean") throw bad("`cases` must be true or false.")
    if (g.cancel !== undefined && typeof g.cancel !== "boolean") throw bad("`cancel` must be true or false.")
    if (g.linked !== undefined && typeof g.linked !== "boolean") throw bad("`linked` must be true or false.")
    return { type: "forget", ...(g.linked ? { linked: true } : {}), id: text("id", RECORD_ID), plan: text("plan", /^[0-9a-f]{64}$/), ...(g.cases ? { cases: true } : {}), ...(g.cancel ? { cancel: true } : {}) }
  }
  if (g.type === "merge") return { type: "merge", keep: text("keep", RECORD_ID), gone: text("gone", RECORD_ID), plan: text("plan", /^[0-9a-f]{64}$/) }
  if (g.type === "distinct") return { type: "distinct", a: text("a", RECORD_ID), b: text("b", RECORD_ID) }
  if (g.type === "record") {
    const action = text("action", /^(create|update|delete|note)$/) as "create" | "update" | "delete" | "note"
    // An empty body is a change too, so it is not read as an absent one.
    const body = g.body === "" ? "" : optional("body", undefined, 200_000)
    return { type: "record", action, kind: text("kind", KIND_NAME), id: optional("id", RECORD_ID), title: optional("title"), status: optional("status"), fields: map("fields"), body, text: optional("text", undefined, 20_000), base: optional("base"), ...by }
  }
  if (g.type === "start") return { type: "start", flow: text("flow", FLOW_NAME), inputs: map("inputs") ?? {}, run: optional("run", RUN_ID), title: optional("title"), trigger: "manual", ...by }
  const run = text("run", RUN_ID)
  if (g.type === "eval_add") {
    const omit = g.omit
    if (omit !== undefined && !(Array.isArray(omit) && omit.length <= 100 && omit.every((name) => typeof name === "string" && name.length <= 100))) throw bad("`omit` must be a list of names.")
    return { type: "eval_add", run, node: text("node", node), eval: optional("eval", /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/), ...(omit ? { omit: omit as string[] } : {}) }
  }
  if (g.type === "decide" && g.all !== undefined && typeof g.all !== "boolean") throw bad("`all` must be true or false.")
  if (g.type === "decide") return { type: "decide", run, node: text("node", node), index: whole("index"), visit: whole("visit"), choice: text("choice"), note: optional("note", undefined, 20_000), fields: map("fields"), since: optional("since"), by: person ?? "you", ...(g.all ? { all: true } : {}) }
  if (g.type === "say") return { type: "say", run, node: text("node", node), index: whole("index"), text: text("text", undefined, 20_000), ...by }
  if (g.type === "cancel") return { type: "cancel", run, note: optional("note", undefined, 20_000), ...by }
  if (g.type === "pause" || g.type === "resume") return { type: g.type, run, ...by }
  if (g.type === "retry") {
    if (g.all !== undefined && typeof g.all !== "boolean") throw bad("`all` must be true or false.")
    if (g.resend !== undefined && typeof g.resend !== "boolean") throw bad("`resend` must be true or false.")
    if (g.accept !== undefined && typeof g.accept !== "boolean") throw bad("`accept` must be true or false.")
    return { type: "retry", run, node: optional("node", node), ...(g.all ? { all: true } : {}), ...(g.resend ? { resend: true } : {}), ...(g.accept ? { accept: true } : {}), ...by }
  }
  throw bad("Unknown gesture type.")
}

const STATUS: Record<string, number> = {
  unknown_run: 404, unknown_flow: 404, unknown_node: 404,
  finished: 409, not_finished: 409, child_run: 409, run_exists: 409, not_reached: 409,
  invalid_flow: 422, invalid_inputs: 422, invalid_choice: 422, invalid_fields: 422, out_of_range: 422, record_not_offered: 422, invalid_run: 422, no_node: 422,
  unknown_record: 404, unknown_kind: 404, conflict: 409, linked: 409,
  resends_writes: 409,
  busy: 409, turns_exhausted: 409, not_chat: 422, invalid_text: 422,
  invalid_kind: 422, invalid_record: 422, missing_link: 422, unsafe_path: 422,
  two_kinds: 422, same_record: 422, history_full: 422, merged: 409, run_going: 409, plan_changed: 409, unpriced_calls: 409, eval_running: 409, day_cap: 409, not_running: 409, no_host: 409, stale: 409, invalid_eval: 422,
  nothing_to_accept: 409, not_yours: 403, sign_in: 403, no_people: 422, already_approved: 409, closed: 503,
}

/** Asked here too: with no host the gesture is only queued, and the refusal would reach nobody. */
function refuseResend(root: string, gesture: HostGesture) {
  if (gesture.type !== "retry" || gesture.resend) return
  const run = readRun(root, gesture.run)
  // A run at work only tries a failed reply again: nothing is sent twice.
  if (run && !["succeeded", "failed", "cancelled"].includes(run.status)) return
  const plan = run && retryPlan(run, gesture.node)
  if (!run || !plan || "error" in plan) return
  const writes = resends({ root, config: loadConfig(root).config, read: (id) => readRun(root, id) }, run, plan.reset, !!gesture.all)
  if (writes.length) throw new HttpError(409, "resends_writes", resendMessage(writes), { writes })
}

function refuseNotOffered(root: string, gesture: HostGesture) {
  if (gesture.type === "start") {
    const def = loadFlow(root, loadConfig(root).config, gesture.flow)?.def
    const left = def && notOffered(root, def.inputs, checkInputs(def, gesture.inputs ?? {}).inputs)
    if (left) throw new HttpError(422, "record_not_offered", `inputs.${left.name}: ${left.message}`, { field: left.name })
  } else if (gesture.type === "decide" || gesture.type === "say") {
    const need = readNeeds(root).find((n) => n.run === gesture.run && n.node === gesture.node && (gesture.index === undefined || n.index === gesture.index))
    const not = need && refused(loadConfig(root).config.people, need.request, gesture.by ?? "you", gesture.type === "decide" ? need.request.options.find((o) => o.id === gesture.choice) : undefined)
    if (not) throw new HttpError(STATUS[not.error]!, not.error, not.message)
    if (gesture.type === "say") return
    const left = need && notOffered(root, need.request.fields, (gesture.fields ?? {}) as Record<string, Json>, readRun(root, gesture.run)?.inputs ?? {})
    if (left) throw new HttpError(422, "record_not_offered", `field "${left.name}": ${left.message}`, { field: left.name })
  }
}

async function apply(root: string, gesture: HostGesture): Promise<Reply> {
  refuseResend(root, gesture)
  // With a host it says so itself.
  if (!hostStatus(root).running) refuseNotOffered(root, gesture)
  // Queued, it would spend money whenever a host next starts.
  if (isEvalGesture(gesture.type) && !(await hostStatus(root)).running) {
    throw new HttpError(409, "no_host", "No host is running to evaluate. Start openflow up, then try again.")
  }
  const sent = await sendGesture(root, gesture)
  const run = gesture.type === "start" ? sent.run : undefined
  const queued: GesturePayload = { ok: true, queued: true, run }
  if (!(await hostStatus(root)).running) return ok(queued)
  const result = await gestureResult(root, sent.id, RESULT_TIMEOUT_MS)
  if (!result) return ok(queued)
  if (!result.ok) throw new HttpError(STATUS[result.error] ?? 400, result.error, result.message, { field: result.field })
  return ok({ ok: true, queued: false, run: gesture.type === "start" ? result.run ?? run : undefined, data: result.data } satisfies GesturePayload)
}

/** A repeated click_id gets the first answer instead of a second gesture. */
export function createGestures(root: string) {
  const clicks = new Map<string, { gesture: string; reply: Promise<Reply> }>()
  return async (body: Record<string, unknown>, person?: string): Promise<Reply> => {
    const gesture = readGesture(body.gesture, person)
    const click = body.click_id
    if (click === undefined) return apply(root, gesture)
    if (typeof click !== "string" || !/^[\x21-\x7e]{1,64}$/.test(click)) throw bad("`click_id` is not valid.")
    const text = JSON.stringify(gesture)
    // Two people may send the same id.
    const at = `${person ?? ""} ${click}`
    const seen = clicks.get(at)
    if (seen) {
      if (seen.gesture !== text) throw new HttpError(409, "click_reused", "This click_id was used for another gesture.")
      return seen.reply
    }
    const reply = apply(root, gesture).catch((e) => {
      if (e instanceof HttpError) return errorReply(e)
      clicks.delete(at)
      throw e
    })
    clicks.set(at, { gesture: text, reply })
    if (clicks.size > CLICKS_MAX) clicks.delete(clicks.keys().next().value!)
    return reply
  }
}
