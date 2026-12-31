// POST /hook/<flow>. The caller proves it holds the secret; the start itself goes through the inbox.
import { missingRecord } from "../../records/inputs.ts"
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import type { IncomingMessage } from "node:http"
import { checkInputs, loadConfig, loadFlows } from "../../def/index.ts"
import type { Json, WebhookTrigger } from "../../types.ts"
import { HttpError, type Reply } from "../../web/http.ts"
import { renderInputs } from "../flow-trigger.ts"
import { newId, sendGesture } from "../inbox.ts"
import { hasJournal, stateFile } from "../state.ts"
import { parseAnswer } from "../../connect/answer.ts"
import { secretStates } from "../../connect/secrets.ts"

const MAX_BODY = 1024 * 1024
const KEPT = 5000

type Delivery = { id: string; run: string; queued?: boolean }
type State = { flows: Record<string, Delivery[]> }

const digest = (text: string) => createHash("sha256").update(text).digest()
const header = (req: IncomingMessage, name: string) => String(req.headers[name] ?? "")
/** Compared when there is no secret, so that every refusal costs the same. */
const NOBODY = randomBytes(32).toString("hex")

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const tooLarge = () => new HttpError(413, "too_large", "Send at most 1 MB.")
  if (Number(header(req, "content-length") || 0) > MAX_BODY) throw tooLarge()
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) throw tooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function proven(req: IncomingMessage, body: Buffer, secret: string): boolean {
  const signature = header(req, "x-openflow-signature")
  const [given, expected] = signature
    ? [signature.toLowerCase(), `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`]
    : [header(req, "authorization"), `Bearer ${secret}`]
  return timingSafeEqual(digest(given), digest(expected))
}

export async function handleHook(root: string, req: IncomingMessage, name: string, query: URLSearchParams, options: { write: boolean; log?: (line: string) => void }): Promise<Reply> {
  if (req.method !== "POST") throw new HttpError(405, "method_not_allowed", "A hook takes POST.")
  if (header(req, "content-type").split(";")[0]!.trim().toLowerCase() !== "application/json") {
    throw new HttpError(415, "unsupported_type", "Send the body as application/json.")
  }
  const body = await readBody(req)

  const config = loadConfig(root).config
  const flow = loadFlows(root, config).find((each) => each.name === name)
  const def = flow?.def
  const trigger = def?.triggers.find((t): t is WebhookTrigger => t.type === "webhook")
  const found = trigger && secretStates(root, config).find((one) => one.name === trigger.secret)
  const secret = found && "value" in found ? found.value : undefined
  if (!proven(req, body, secret ?? NOBODY) || !secret) {
    // Only the log says which: the caller learns nothing about the flows.
    const why = !flow ? "no flow has that name" : !def ? `the flow has errors: openflow validate ${name}` : !trigger ? "the flow has no webhook trigger"
      : !secret ? `secret "${trigger.secret}" ${found && "problem" in found ? found.problem : "is not in config.yaml"}` : "the signature or token does not fit its secret"
    options.log?.(`hook ${JSON.stringify(name.slice(0, 60))} refused: ${why}`)
    throw new HttpError(401, "unauthorized", "No hook accepts this request.")
  }
  if (!options.write) throw new HttpError(403, "read_only", "This server is read-only: start it without --read-only to accept hooks.")

  let payload: Json
  try { payload = parseAnswer(body.toString("utf8")) } catch { throw new HttpError(400, "invalid_json", "The body is not JSON.") }
  let inputs: Record<string, Json>
  try { inputs = renderInputs(trigger!.inputs, { request: { body: payload, query: Object.fromEntries(query) } }) } catch (e) {
    throw new HttpError(400, "invalid_inputs", (e as Error).message)
  }
  const problem = checkInputs(def!, inputs).problems[0]
  if (problem) throw new HttpError(400, "invalid_inputs", `${problem.path}: ${problem.message}`)

  const missing = missingRecord(root, def!.inputs, inputs)
  if (missing) throw new HttpError(400, "unknown_record", `inputs.${missing.name}: ${missing.message}`)

  // Nothing below awaits, so two equal deliveries cannot both pass.
  const state = stateFile<State>(root, "hooks.json", { flows: {} })
  const list = Object.hasOwn(state.data.flows, name) ? state.data.flows[name]! : []
  const sent = header(req, "x-openflow-delivery")
  const id = sent && digest(sent).toString("hex")
  let delivery = id ? list.find((d) => d.id === id) : undefined
  const repeated = !!delivery
  if (!delivery) {
    delivery = { id, run: newId() }
    if (id) {
      state.data.flows[name] = [...list, delivery].slice(-KEPT)
      state.save()
    }
  }
  // A host that died between the record and the gesture: the same run id makes sending again harmless.
  if (!delivery.queued && !hasJournal(root, delivery.run)) {
    sendGesture(root, { type: "start", flow: name, inputs, run: delivery.run, trigger: "webhook" })
    if (id) {
      delivery.queued = true
      state.save()
    }
  }
  return { status: 202, body: { run: delivery.run, ...(repeated ? { repeated: true } : {}) } }
}

/** Flows that can be called, for `up` to print their addresses. */
export function hookFlows(root: string): string[] {
  return loadFlows(root, loadConfig(root).config).flatMap((flow) => (flow.def?.triggers.some((t) => t.type === "webhook") ? [flow.name] : []))
}
