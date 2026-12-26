// An MCP client for one piece of work: speak the new revision, fall back to the handshake, list and call, close.
import { gitEnv } from "../../../root.ts"
import { sandboxAdvice, sandboxed } from "../../run/exec/script.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { Connection, FlowsConfig, Json } from "../../types.ts"
import { ConnectError } from "../error.ts"
import { mask } from "../mask.ts"
import { secretStates } from "../secrets.ts"
import { renderSecret } from "../template.ts"
import { endSession, post, type HttpOptions, type Posted } from "./http.ts"
import { stdio } from "./stdio.ts"
import { clientInfo, headerValue, meta, NEW_ERRORS, OLD_REVISION, paramHeaders, refused, REVISION, type Message } from "./wire.ts"

export type McpConnection = Extract<Connection, { type: "mcp" }>
type Command = Extract<McpConnection, { command: string[] }>
type Remote = Extract<McpConnection, { url: string }>
export type Tool = { name: string; description?: string; inputSchema?: Json; readOnly: boolean; /** The server says it changes something. */ writes?: boolean }
export type McpClient = {
  revision: string
  tools(): Promise<Tool[]>
  /** `sending` runs when the call is about to leave. */
  call(tool: Tool | string, args: Record<string, Json>, sending?: () => void): Promise<Record<string, Json>>
  close(): Promise<void>
}
export type McpOptions = { root: string; config: FlowsConfig; signal: AbortSignal; timeoutMs: number; graceMs?: number; stderr?: (chunk: Buffer) => void }

/** How long a stdio server may ignore `server/discover` before it is taken for an old one. */
const PROBE_MS = 5000
const MAX_PAGES = 100

type Send = (method: string, params: Record<string, Json>, extra?: Record<string, string>) => Promise<Message>
type Session = { revision: string; send: Send; close: () => Promise<void> }

function render(values: Record<string, string>, options: McpOptions): Record<string, string> {
  const states = secretStates(options.root, options.config)
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(renderSecret(value, {}, states))]))
}

const result = (reply: Message): Record<string, Json> => {
  if (reply.error) throw refused(reply.error)
  if (!isObject(reply.result)) throw new ConnectError("mcp_protocol", "the server answered without a result", false)
  return reply.result
}

const handshake = { protocolVersion: OLD_REVISION, capabilities: {}, clientInfo }

/** True when the discover answer shows a server of the new revision. */
const speaksNew = (reply: Message | undefined) =>
  !!reply && !reply.error && isObject(reply.result) && (!Array.isArray(reply.result.supportedVersions) || reply.result.supportedVersions.includes(REVISION))

async function overStdio(connection: Command, options: McpOptions, deadline: Promise<never>): Promise<Session> {
  const own = render(connection.env, options)
  const env: NodeJS.ProcessEnv = { ...gitEnv(), ...own }
  let argv = connection.command
  if (connection.sandbox) {
    const wrapped = sandboxed(options.root, options.config, argv, env, Object.keys(own))
    if (!wrapped) throw new ConnectError("sandbox_unavailable", `no usable sandbox: ${sandboxAdvice()}, or set "sandbox: false" on the connection to opt out`, false)
    argv = wrapped
  }
  const pipe = stdio({ argv, cwd: options.root, env, graceMs: options.graceMs ?? 2000, stderr: options.stderr ?? (() => {}) })
  let id = 0
  const ask = (method: string, params: Record<string, Json>) => Promise.race([pipe.request({ jsonrpc: "2.0", id: ++id, method, params }), deadline])
  const modern = (): Session => ({ revision: REVISION, send: (method, params) => ask(method, { ...params, _meta: meta() }), close: () => pipe.close() })
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const discover = ask("server/discover", { _meta: meta() })
    discover.catch(() => {})
    const silent = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), Math.min(PROBE_MS, options.timeoutMs / 2)) })
    const first = await Promise.race([discover, silent]).finally(() => clearTimeout(timer))
    if (speaksNew(first)) return modern()
    const hello = await ask("initialize", handshake)
    if (hello.error) {
      // A new server that was only slow to start answers the first question after all.
      if (speaksNew(await discover)) return modern()
      throw refused(hello.error)
    }
    const revision = String(result(hello).protocolVersion ?? OLD_REVISION)
    pipe.notify({ jsonrpc: "2.0", method: "notifications/initialized" })
    return { revision, send: ask, close: () => pipe.close() }
  } catch (e) {
    await pipe.close()
    throw e
  }
}

function judged(posted: Posted, url: URL): Message {
  const { status, reply, text } = posted
  const where = url.origin + url.pathname
  if (status === 401 || status === 403) throw new ConnectError("auth", `${where} refused the credentials (${status}): check the connection's headers and secrets`, false)
  if (reply?.error) return reply
  if (status >= 200 && status < 300 && reply) return reply
  const busy = [408, 425, 429].includes(status) || status >= 500
  throw new ConnectError("http_status", `${where} answered ${status}: ${mask(text).replace(/\s+/g, " ").trim().slice(0, 300)}`, busy)
}

async function overHttp(connection: Remote, options: McpOptions): Promise<Session> {
  const target: HttpOptions = { url: new URL(connection.url), headers: render(connection.headers, options), signal: options.signal, timeoutMs: options.timeoutMs }
  let id = 0
  const message = (method: string, params: Record<string, Json>): Message => ({ jsonrpc: "2.0", id: ++id, method, params })
  const newHeaders = (method: string, params: Record<string, Json>) => ({
    "MCP-Protocol-Version": REVISION,
    "Mcp-Method": method,
    ...(typeof params.name === "string" ? { "Mcp-Name": headerValue(params.name) } : {}),
  })
  const modern: Session = {
    revision: REVISION,
    send: async (method, params, extra) => judged(await post(target, message(method, { ...params, _meta: meta() }), { ...newHeaders(method, params), ...extra }), target.url),
    close: async () => {},
  }
  const first = await post(target, message("server/discover", { _meta: meta() }), newHeaders("server/discover", {}))
  const newError = first.reply?.error && NEW_ERRORS.includes(first.reply.error.code)
  if (newError) throw refused(first.reply!.error!)
  if (speaksNew(first.reply) && first.status < 300) return modern
  if (![400, 404, 405].includes(first.status) && !(first.status < 300)) judged({ ...first, reply: undefined }, target.url)

  const hello = await post(target, message("initialize", handshake), {})
  const revision = String(result(judged(hello, target.url)).protocolVersion ?? OLD_REVISION)
  const held = { "MCP-Protocol-Version": revision, ...(hello.session ? { "Mcp-Session-Id": hello.session } : {}) }
  const noted = await post(target, { jsonrpc: "2.0", method: "notifications/initialized" }, held)
  if (noted.status >= 300) judged(noted, target.url)
  return {
    revision,
    send: async (method, params) => judged(await post(target, message(method, params), held), target.url),
    close: async () => { if (hello.session) await endSession(target, held) },
  }
}

function toTool(value: Json): Tool[] {
  if (!isObject(value) || typeof value.name !== "string") return []
  const hints = isObject(value.annotations) ? value.annotations : {}
  return [{
    name: value.name, readOnly: hints.readOnlyHint === true,
    ...(hints.readOnlyHint === false || hints.destructiveHint === true ? { writes: true } : {}),
    ...(typeof value.description === "string" ? { description: value.description } : {}),
    ...(value.inputSchema === undefined ? {} : { inputSchema: value.inputSchema }),
  }]
}

function asked(requests: Json | undefined): string {
  const list = isObject(requests) ? Object.values(requests) : Array.isArray(requests) ? requests : []
  return list.flatMap((one) => {
    if (!isObject(one)) return []
    const params = isObject(one.params) ? one.params : {}
    return [`${String(one.method)}${typeof params.message === "string" ? ` "${params.message.slice(0, 200)}"` : ""}`]
  }).join(", ") || "something it does not name"
}

/** The whole piece of work shares one time limit. The caller closes the client. */
export async function connectMcp(connection: McpConnection, options: McpOptions): Promise<McpClient> {
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(new ConnectError("timeout", `the server did not answer within ${options.timeoutMs} ms`)), options.timeoutMs)
  const signal = AbortSignal.any([options.signal, limit.signal])
  const why = () => (options.signal.aborted ? new ConnectError("aborted", "stopped") : limit.signal.reason as ConnectError)
  const deadline = new Promise<never>((_, reject) => {
    if (signal.aborted) return reject(why())
    signal.addEventListener("abort", () => reject(why()), { once: true })
  })
  deadline.catch(() => {})
  /** An abort surfaces as whatever it interrupted: say what it was. */
  const bounded = async <T>(work: Promise<T>): Promise<T> => {
    try { return await Promise.race([work, deadline]) } catch (e) { throw signal.aborted ? why() : e }
  }
  let session: Session
  try {
    if (signal.aborted) throw why()
    const inner = { ...options, signal }
    session = await bounded("command" in connection ? overStdio(connection, inner, deadline) : overHttp(connection, inner))
  } catch (e) {
    clearTimeout(timer)
    throw e
  }
  const send = async (method: string, params: Record<string, Json>, extra?: Record<string, string>) => result(await bounded(session.send(method, params, extra)))
  return {
    revision: session.revision,
    async tools() {
      const out: Tool[] = []
      let cursor: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        const got = await send("tools/list", cursor === undefined ? {} : { cursor })
        if (!Array.isArray(got.tools)) throw new ConnectError("mcp_protocol", "the server's tool list is not a list", false)
        out.push(...got.tools.flatMap(toTool))
        cursor = typeof got.nextCursor === "string" && got.nextCursor ? got.nextCursor : undefined
        if (cursor === undefined) return out
      }
      throw new ConnectError("too_large", "the server's tool list does not end", false)
    },
    async call(tool, args, sending) {
      const name = typeof tool === "string" ? tool : tool.name
      const headers = typeof tool === "string" ? {} : paramHeaders(tool.inputSchema, args)
      if (signal.aborted) throw why()
      sending?.()
      const got = await send("tools/call", { name, arguments: args }, headers)
      if (got.resultType === "input_required") {
        throw new ConnectError("input_required", `the tool "${name}" asks for input, which a flow cannot give: ${asked(got.inputRequests)}. Pass it in \`arguments\``, false)
      }
      return got
    },
    async close() {
      clearTimeout(timer)
      await session.close()
    },
  }
}
