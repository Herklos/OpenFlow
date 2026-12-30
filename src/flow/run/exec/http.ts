// `http` nodes: build the request from templates and the connection, send it once, judge the answer.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { filesToSend, type Outgoing } from "../../attach/send.ts"
import { ConnectError } from "../../connect/error.ts"
import { mask, maskBytes, maskData } from "../../connect/mask.ts"
import { isWrite } from "../../connect/nodes.ts"
import { open, place, readBody, type Exchange } from "../../connect/request.ts"
import { secretStates } from "../../connect/secrets.ts"
import { addQuery, buildUrl, renderSecret, renderUrl } from "../../connect/template.ts"
import { renderTemplate, validateOutput } from "../../def/index.ts"
import { FileError } from "../../files/paths.ts"
import type { Artifact, Connection, FlowsConfig, HttpNode, Json } from "../../types.ts"
import { mimeOf } from "../artifacts/types.ts"
import { nodeDir, runDir } from "../journal.ts"
import { textOf, type Scope } from "../scope.ts"
import { fail, messageOf, type Outcome } from "./outcome.ts"

export type ConnectJob<Node> = {
  root: string
  config: FlowsConfig
  node: Node
  run: string
  visit: number
  index?: number
  scope: Scope
  /** Journals that a write is about to leave, before it does. Throws when the attempt is no longer wanted. */
  sending: () => void
  /** In a dry run: takes a write in place of the service. */
  withhold?: (call: { what: string; body?: Json }) => Outcome
}

const DEFAULT_TIMEOUT = 60_000
const RETRY_AFTER_MAX = 5 * 60_000

export function logger(job: ConnectJob<{ id: string }>): (line: string) => void {
  const dir = nodeDir(job.root, job.run, job.node.id, job.visit, job.index)
  mkdirSync(dir, { recursive: true })
  return (line) => appendFileSync(join(dir, "log.txt"), `${mask(line)}\n`)
}

export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, RETRY_AFTER_MAX) : undefined
}

/** The request as it will be sent. Renders the templates, so it also serves `openflow test`. */
export function prepare(job: Pick<ConnectJob<HttpNode>, "root" | "config" | "node" | "scope">, states = secretStates(job.root, job.config)) {
  const { node, scope, config } = job
  let connection: (Connection & { type: "http" }) | undefined
  if (node.connection !== undefined) {
    const found = config.connections?.[node.connection]
    if (found?.type !== "http") throw new ConnectError("unknown_connection", `there is no http connection "${node.connection}" in .flows/config.yaml`, false)
    connection = found
  }
  const url = buildUrl(renderUrl(node.url, scope), connection?.base_url)
  const query = renderSecret(node.query, scope, states) as Record<string, Json>
  addQuery(url, query)
  const headers: Record<string, string> = {}
  const set = (from: Record<string, string>) => {
    for (const [name, value] of Object.entries(from)) headers[name.toLowerCase()] = textOf(renderSecret(value, scope, states))
  }
  set(connection?.headers ?? {})
  set(node.headers)
  let body: string | undefined
  // The names only: `openflow test` has no files, and they are read when the request goes.
  const sent = node.files ? renderTemplate(node.files, scope) as Record<string, Json> : undefined
  const whole = node.body_file === undefined ? undefined : renderTemplate(node.body_file, scope)
  const fields = sent && node.body !== undefined ? renderTemplate(node.body, scope) as Record<string, Json> : {}
  // Of a form it names the separator, which is not known yet.
  if (sent) delete headers["content-type"]
  if (node.body !== undefined && !sent) {
    const value = renderTemplate(node.body, scope)
    const type = headers["content-type"] ?? ""
    if (typeof value === "string") headers["content-type"] ||= "text/plain; charset=utf-8"
    else headers["content-type"] ||= "application/json"
    if (typeof value === "string") body = value
    else if (type.startsWith("application/x-www-form-urlencoded") && value && typeof value === "object" && !Array.isArray(value)) {
      const form = new URLSearchParams()
      for (const [key, item] of Object.entries(value)) form.append(key, textOf(item))
      body = form.toString()
    } else body = JSON.stringify(value)
  }
  return { url, headers, body, connection, sent, fields, whole }
}

const UPLOAD_MAX = 50 * 1024 * 1024

/** The body with its files, and what to say of them. */
function upload(job: ConnectJob<HttpNode>, ready: ReturnType<typeof prepare>): { body?: Exchange["body"]; said: string } {
  const { sent, fields, whole, headers, body } = ready
  const from = { root: job.root, cwd: job.root, run: job.run, scope: job.scope }
  const said = (files: Outgoing[]) => (files.length ? `, ${files.map((f) => `${f.name} (${f.data.length} bytes)`).join(", ")}` : ", no file")
  try {
    if (whole !== undefined) {
      const files = filesToSend(from, whole, "body_file", UPLOAD_MAX)
      if (files.length !== 1) throw new ConnectError("invalid_attachment", `\`body_file\` names ${files.length ? `${files.length} files` : "no file"}: it is one`, false)
      headers["content-type"] ||= files[0]!.type
      return { body: new Uint8Array(files[0]!.data), said: said(files) }
    }
    if (!sent) return { body, said: "" }
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) for (const one of Array.isArray(value) ? value : [value]) form.append(name, textOf(one))
    const all = Object.entries(sent).flatMap(([name, value]) => filesToSend(from, value, `files.${name}`, UPLOAD_MAX).map((file) => ({ name, file })))
    if (all.reduce((sum, { file }) => sum + file.data.length, 0) > UPLOAD_MAX) throw new ConnectError("too_large", `the files are over ${UPLOAD_MAX / 1024 / 1024} MB together`, false)
    for (const { name, file } of all) form.append(name, new Blob([new Uint8Array(file.data)], { type: file.type }), file.name)
    return { body: form, said: said(all.map(({ file }) => file)) }
  } catch (e) {
    if (e instanceof FileError) throw new ConnectError(e.code, e.message, false)
    throw e
  }
}

const fileName = (disposition: string | null, url: URL): string => {
  const named = /filename="?([^";]+)"?/i.exec(disposition ?? "")?.[1]
  const last = named ?? url.pathname.split("/").filter(Boolean).at(-1) ?? ""
  return last.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(-100) || "body"
}

/** Kept where `artifacts` keeps its files, so it is listed, served and copied like them. */
function saveFile(job: ConnectJob<HttpNode>, response: Response, url: URL, bytes: Buffer): { value: Json; artifact: Artifact } {
  const prefix = job.index === undefined ? `${job.visit}` : `${job.visit}.${job.index}`
  const name = fileName(response.headers.get("content-disposition"), url)
  const path = `files/${job.node.id}/${prefix}/${name}`
  mkdirSync(join(runDir(job.root, job.run), "files", job.node.id, prefix), { recursive: true })
  const content = maskBytes(bytes)
  writeFileSync(join(runDir(job.root, job.run), path), content)
  const type = response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream"
  const known = mimeOf(name)
  const artifact: Artifact = { name, path, size: content.length, type: known === "application/octet-stream" ? type : known, visit: job.visit, ...(job.index === undefined ? {} : { index: job.index }) }
  return { value: { name, path, size: content.length, type }, artifact }
}

function parseBody(job: ConnectJob<HttpNode>, response: Response, bytes: Buffer): Json {
  const text = bytes.toString("utf8")
  if (job.node.output_as === "text") return text
  if (!text.trim()) return null
  try { return JSON.parse(text) as Json } catch {
    if (/json/i.test(response.headers.get("content-type") ?? "")) throw new ConnectError("invalid_output", "the answer says it is JSON and is not")
    return text
  }
}

async function exchange(job: ConnectJob<HttpNode>, signal: AbortSignal, log: (line: string) => void): Promise<Outcome> {
  const { node } = job
  const write = isWrite(node)
  const ready = prepare(job)
  const { url, headers, connection } = ready
  const { body, said } = upload(job, ready)
  const timeoutMs = node.timeout_ms ?? connection?.timeout_ms ?? DEFAULT_TIMEOUT
  if (write && job.withhold) {
    log(`${node.method} ${place(url)}${said}: not sent, this is a dry run`)
    return job.withhold({ what: `${node.method} ${place(url)}${said}`, ...(node.body === undefined ? {} : { body: maskData(renderTemplate(node.body, job.scope)) }) })
  }
  if (write) job.sending()
  log(`${node.method} ${place(url)}${said}`)
  const opened = await open({ url, method: node.method, headers, body, signal, timeoutMs, pinned: !!connection })
  const { response } = opened
  let bytes: Buffer
  try {
    bytes = await readBody(response)
  } catch (e) {
    throw opened.fail(e)
  }
  opened.done()
  log(`${response.status} ${response.statusText} (${bytes.length} bytes)`)
  const ok = node.ok_status ? node.ok_status.includes(response.status) : response.status >= 200 && response.status < 300
  // Masked here, before anything is cut: a cut through a value would leave half of it.
  const reply = Object.fromEntries([...response.headers].filter(([name]) => name !== "set-cookie"))
  const output = (value: Json): Json => maskData({ status: response.status, headers: reply, body: value })
  if (!ok) {
    const excerpt = mask(bytes.toString("utf8")).replace(/\s+/g, " ").trim().slice(0, 300)
    let parsed: Json = bytes.toString("utf8").slice(0, 64 * 1024)
    try { parsed = JSON.parse(bytes.toString("utf8")) as Json } catch { /* text */ }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null
    const why = location ? `: it redirects to ${new URL(location, url).origin}, and a write is not sent twice` : excerpt ? `: ${excerpt}` : ""
    const busy = [408, 425, 429].includes(response.status) || response.status >= 500
    const outcome = fail("http_status", `${node.method} ${place(opened.url)} answered ${response.status}${why}`, busy && !write)
    const after = busy ? retryAfter(response.headers.get("retry-after")) : undefined
    if (after !== undefined) outcome.error!.retry_after_ms = after
    return { ...outcome, output: output(parsed) }
  }
  const file = node.output_as === "file" ? saveFile(job, response, opened.url, bytes) : undefined
  const value = file ? file.value : node.method === "HEAD" ? null : parseBody(job, response, bytes)
  const problems = node.output ? validateOutput(node.output, value) : []
  if (problems.length) return { ...fail("invalid_output", problems.join("; "), !write), output: output(value) }
  return { status: "succeeded", output: output(value), ...(file ? { artifacts: [file.artifact] } : {}) }
}

/** What a failed call gives. A write that may have left is never tried again by itself. */
export function failure(e: unknown, write: boolean, sent: boolean): Outcome {
  const known = e instanceof ConnectError ? e : undefined
  const code = known?.code ?? "request_failed"
  const retryable = (known?.retryable ?? false) && !(write && sent && code !== "unreachable")
  const note = write && sent && code !== "unreachable" ? " (the write may have reached the server, so it is not sent again by itself)" : ""
  const outcome = fail(code, `${mask(messageOf(e))}${note}`, retryable)
  if (known?.retryAfterMs !== undefined) outcome.error!.retry_after_ms = known.retryAfterMs
  return outcome
}

export async function runHttp(job: ConnectJob<HttpNode>, signal: AbortSignal): Promise<Outcome> {
  let sent = false
  const log = logger(job)
  try {
    return await exchange({ ...job, sending: () => { job.sending(); sent = true } }, signal, log)
  } catch (e) {
    log(messageOf(e))
    return failure(e, isWrite(job.node), sent)
  }
}
