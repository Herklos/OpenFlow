import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { isolatedSessionConfig } from "../../sandbox.ts"
import { withGatewayPlugin } from "../gateway/inject.ts"
import { PHONE_FILES } from "../phone/place.ts"
import { ProviderError, type AgentEvent, type AgentProvider, type AgentRequest, type AgentResult, type ProviderConfig } from "../types.ts"
import { cancelled, clean, fromValue, nodeSecrets } from "./errors.ts"
import { call, HttpError, subscribe, type Target } from "./http.ts"
import { serve, type Served } from "./serve.ts"
import { HOLD_MS, Meter, totalOf, usageLine } from "./usage.ts"

type Config = Extract<ProviderConfig, { type: "opencode" }>
type Options = { env: NodeJS.ProcessEnv; root: string; log: (line: string) => void }

export function modelRef(model: string): { providerID: string; id: string } {
  const at = model.indexOf("/")
  if (at < 1 || at === model.length - 1) throw new ProviderError("model_unavailable", `model must be provider/id: ${model}`, "provider", false)
  return { providerID: model.slice(0, at), id: model.slice(at + 1) }
}

/** `access: { files }`: everything denied, then these reads. Without a search tool: opencode matches its rules against the pattern searched for, not the files. */
function onlyReading(reads: AgentRequest["reads"]) {
  if (!reads) return []
  const read = (effect: "allow" | "deny") => (resource: string) => ({ action: "read", resource, effect })
  const below = (folder: string) => [folder, `${folder}/*`]
  // Links are shut last: opencode follows them, and judges the name it was asked for.
  return [{ action: "*", resource: "*", effect: "deny" as const }, ...[...reads.files, ...reads.folders.flatMap(below)].map(read("allow")), ...reads.shut.flatMap(below).map(read("deny"))]
}

/** A dry run: tools the person gave opencode themselves could write anywhere, so only known ones are left.
 *  Nobody can be asked, so a command or an edit is refused unless our plugin has seen that it stays in the copy. */
const DRY_TOOLS = ["read", "grep", "glob", "webfetch", "websearch", "skill", "todowrite"]
const dryRules = ({ gateway_tools = [] }: AgentRequest) => [{ action: "*", resource: "*", effect: "deny" as const }, ...[...DRY_TOOLS, ...gateway_tools].map((action) => ({ action, resource: "*", effect: "allow" as const })), ...["shell", "edit"].map((action) => ({ action, resource: "*", effect: "ask" as const }))]

/** What the session may do. Later rules win. */
function rules(request: AgentRequest, dry: boolean) {
  const isolated = request.isolated ? isolatedSessionConfig(request.cwd) : undefined
  // Shell writes are not covered by this; the engine's tree check is.
  const denied = request.readonly ? [{ action: "edit", resource: "*", effect: "deny" as const }] : []
  // Last, so that no allow above gives it back. It covers the read tool, sandbox or not.
  const secrets = ["*.flows/secrets.env", PHONE_FILES].map((resource) => ({ action: "read", resource, effect: "deny" as const }))
  // With every action denied opencode leaves the tools out of the call, which also makes it cheaper.
  const none = request.toolless ? [{ action: "*", resource: "*", effect: "deny" as const }] : []
  return [...(dry ? dryRules(request) : []), ...(isolated?.permissions ?? []), ...denied, ...onlyReading(request.reads), ...secrets, ...none]
}

// What an attached server gets besides the node's variables: our own environment is not sent to it.
const SHARED_ENV = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "TMPDIR", "TZ"]
const enc = encodeURIComponent
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function toolLine(name: string, input: any): string {
  for (const key of ["command", "path", "filePath", "file_path", "pattern", "url", "query", "description"])
    if (typeof input?.[key] === "string") return `${name} ${input[key]}`.slice(0, 200)
  return name
}

/** opencode asks again by itself, and longer apart each time: without this line the step looks idle. */
const refusedLine = ({ attempt, at, error }: any): string =>
  `call refused, try ${attempt ?? "?"} at ${new Date(typeof at === "number" ? at : Date.now()).toISOString()}: ${clean(String(error?.message ?? "no reason given"))}`

// The bytes go with the request: an attached server may be elsewhere, and a sandboxed one may not read the project.
const attached = ({ files }: AgentRequest) =>
  files?.length ? { files: files.map((f) => ({ uri: `data:${f.type};base64,${readFileSync(f.path).toString("base64")}`, name: f.name })) } : {}

const metadata = ({ run, node, gateway }: AgentRequest) => ({ openflow: { run, node, ...(gateway ? { gateway } : {}) } })

const INSTALL = "Install it with: npm install -g @opencode/cli"

export class OpencodeProvider implements AgentProvider {
  readonly name: string
  private config: Config
  private opts: Options
  private served?: Promise<Served>
  private closed = new AbortController()

  constructor(name: string, config: Config, opts: Options) {
    this.name = name
    this.config = config
    this.opts = opts
  }

  private bin(): string {
    return this.config.bin || this.opts.env.OPENFLOW_OPENCODE_BIN || "opencode"
  }

  private password(): string | undefined {
    return this.config.password_env ? this.opts.env[this.config.password_env] : undefined
  }

  private async target(): Promise<Target & { env?: NodeJS.ProcessEnv }> {
    if (this.config.url) return { url: this.config.url, password: this.password() }
    if (!this.served) {
      // The server gets the gateway plugin, so that a worktree without the installed one has the tools too.
      const env = withGatewayPlugin(this.opts.root, this.opts.env)
      const started = serve({ bin: this.bin(), root: this.opts.root, env, log: this.opts.log })
      this.served = started
      const forget = () => { if (this.served === started) this.served = undefined }
      started.then((s) => s.child.once("exit", forget), forget)
    }
    return this.served
  }

  async check(): Promise<string[]> {
    if (this.config.password_env && !this.password()) return [`${this.name}: ${this.config.password_env} is not set`]
    if (this.config.url) {
      try { await call({ url: this.config.url, password: this.password() }, "GET", "/api/info", undefined, AbortSignal.timeout(5000)); return [] }
      catch (e) { return [`${this.name}: no opencode server at ${this.config.url}: ${clean((e as Error).message)}`] }
    }
    const r = spawnSync(this.bin(), ["--version"], { env: this.opts.env, encoding: "utf8", timeout: 20_000 })
    if (r.status !== 0) return [`${this.name}: cannot run ${this.bin()}. ${INSTALL}`]
    // 1.x has another server API: it would start and then fail the first agent node.
    const version = /(\d+)\.\d+\.\d+/.exec(r.stdout)
    return version && Number(version[1]) < 2 ? [`${this.name}: found opencode ${version[0]}, and OpenFlow needs 2.4 or later. ${INSTALL}`] : []
  }

  async close(): Promise<void> {
    this.closed.abort()
    const served = this.served
    this.served = undefined
    await served?.then((s) => s.stop(), () => {})
  }

  async run(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    const stop = AbortSignal.any([signal, this.closed.signal])
    if (stop.aborted) throw cancelled()
    const secrets = nodeSecrets(request.env)
    let session = request.session
    let target: (Target & { env?: NodeJS.ProcessEnv }) | undefined
    let events: { close(): void } | undefined
    let used: Meter | undefined
    const interrupt = async () => {
      if (target && session) await call(target, "POST", `/api/session/${enc(session)}/interrupt`, undefined, AbortSignal.timeout(5000)).catch(() => {})
    }
    let interrupted: Promise<void> | undefined
    // Asked before the interruption ends the request.
    let cut: { input: number; output: number; cached?: number } | undefined
    let known = 0
    const onAbort = () => {
      cut = used?.cut(Math.ceil(((request.system?.length ?? 0) + request.prompt.length) / 4) + (request.toolless ? 500 : 6000))
      known = used?.now().input_tokens ?? 0
      interrupted = interrupt()
    }
    stop.addEventListener("abort", onAbort)
    try {
      target = await this.target()
      if (stop.aborted) throw cancelled()
      const model = request.model ?? this.config.model
      const held = target.env ? HOLD_MS : 0
      used = new Meter(undefined, undefined, held)
      if (session) {
        // Without what it used before, its total would be counted a second time.
        const before = await this.used(target, session)
        used = before && new Meter(session, before, held)
        if (model) await call(target, "POST", `/api/session/${enc(session)}/model`, { model: { ...modelRef(model), ...(request.effort ? { variant: request.effort } : {}) } }, stop)
        // A continued session has the token of an attempt that is over.
        if (request.gateway) await call(target, "PATCH", `/api/session/${enc(session)}`, { metadata: metadata(request) }, stop)
        // The list may name other files than it did when the session was made.
        if (request.reads || request.toolless !== undefined) await call(target, "PATCH", `/api/session/${enc(session)}`, { permissions: rules(request, !!this.opts.env.OPENFLOW_DRY) }, stop)
      } else session = await this.create(target, request, model, stop)
      if (Object.keys(request.env).length) await this.environment(target, session, request.env, stop)
      onEvent({ kind: "status", text: "session", session })
      const stream = await this.follow(target, session, onEvent, used)
      events = stream
      if (stop.aborted) throw cancelled()
      const text = request.system && !request.session ? `${request.system}\n\n${request.prompt}` : request.prompt
      const sent = await call(target, "POST", `/api/session/${enc(session)}/prompt`, { text, ...attached(request) }, stop)
      const messages = await this.settle(target, session, sent.data.id, stop)
      // Events travel on their own stream: let it reach the end of the run before closing it.
      await Promise.race([stream.ended, sleep(2000)])
      const result = this.result(session, messages, secrets)
      const all = await this.settled(target, session, used)
      return all && all.cost_usd >= result.usage!.cost_usd! && all.input_tokens >= result.usage!.input_tokens! ? { ...result, usage: all } : result
    } catch (e) {
      if (stop.aborted) {
        // The abort may have fired before the prompt was admitted: interrupt again now that nothing more is sent.
        await interrupted
        await interrupt()
      }
      const all = target && session ? await this.settled(target, session, used) : undefined
      // One that ended in the same moment has said what it used.
      if (cut && all && all.input_tokens > known) cut = undefined
      if (cut || (all && Object.values(all).some(Boolean))) onEvent({ kind: "activity", text: "", session, ...(all ? { usage: all } : {}), ...(cut ? { cut } : {}) })
      if (stop.aborted) {
        throw cancelled()
      }
      if (e instanceof ProviderError) throw e
      if (e instanceof HttpError)
        throw new ProviderError(e.status >= 500 ? "provider_error" : "opencode_http", clean(e.message, secrets), e.status >= 500 ? "provider" : "agent", e.status >= 500)
      throw new ProviderError("opencode_unreachable", clean((e as Error).message, secrets), "agent")
    } finally {
      stop.removeEventListener("abort", onAbort)
      events?.close()
    }
  }

  private async used(target: Target, session: string) {
    return call(target, "GET", `/api/session/${enc(session)}`, undefined, AbortSignal.timeout(5000)).then((r) => r?.data?.tokens && totalOf(r.data), () => undefined)
  }

  /** The last word on what the call used: an event can come after its end. */
  private async settled(target: Target, session: string, meter: Meter | undefined) {
    if (!meter) return
    const last = await this.used(target, session)
    return last ? meter.set(session, last) : meter.now()
  }

  private async create(target: Target, request: AgentRequest, model: string | undefined, signal: AbortSignal): Promise<string> {
    const agent = request.agent ?? this.config.agent
    const made = await call(target, "POST", "/api/session", {
      title: request.title,
      ...(agent ? { agent } : {}),
      ...(model ? { model: { ...modelRef(model), ...(request.effort ? { variant: request.effort } : {}) } } : {}),
      location: { directory: request.cwd },
      permissions: rules(request, !!this.opts.env.OPENFLOW_DRY),
      // The openflow plugin reads this: a node's session cannot decide human nodes.
      metadata: metadata(request),
    }, signal)
    return made.data.id as string
  }

  /** The endpoint replaces the session's variables, so the usual ones are sent along. */
  private async environment(target: Target & { env?: NodeJS.ProcessEnv }, session: string, extra: Record<string, string>, signal: AbortSignal) {
    const base = target.env
      ? Object.entries(target.env).filter(([name]) => !name.startsWith("OPENCODE"))
      : SHARED_ENV.map((name) => [name, this.opts.env[name]] as const)
    const set = base.filter((e): e is [string, string] => e[1] !== undefined)
    await call(target, "PUT", `/api/session/${enc(session)}/environment`, { variables: { ...Object.fromEntries(set), ...extra, OPENFLOW_ENV: Object.keys(extra).join(",") } }, signal)
  }

  /** Live events of the session and its subagents. Nobody watches: permission requests and forms are refused. */
  private async follow(target: Target, session: string, onEvent: (event: AgentEvent) => void, meter?: Meter) {
    let finish = () => {}
    const ended = new Promise<void>((resolve) => { finish = resolve })
    const mine = new Set([session])
    const names = new Map<string, string>()
    // opencode ends a text after the tools that follow it have been called: they are told in the order they were said.
    let writing = false
    const after: AgentEvent[] = []
    const catchUp = () => { writing = false; for (const e of after.splice(0)) onEvent(e) }
    const refuse = (path: string, method: string, body?: unknown) => void call(target, method, path, body).catch(() => {})
    const stream = await subscribe(target, "/api/event", ({ type, data }) => {
      if (type === "session.created" && mine.has(data?.parentID)) mine.add(data.sessionID)
      const sid = data?.sessionID ?? data?.form?.sessionID
      if (!mine.has(sid)) return
      onEvent({ kind: "activity", text: "" })
      meter?.see(sid, type, data)
      if (sid === session && /^session\.execution\.(succeeded|failed|interrupted)$/.test(type)) { catchUp(); finish() }
      else if (type === "session.text.started") writing = sid === session
      else if (type === "session.text.ended") {
        if (data.text) onEvent({ kind: "text", text: data.text, session })
        if (sid === session) catchUp()
      } else if (type === "session.retry.scheduled") onEvent({ kind: "status", text: refusedLine(data), session })
      else if (type === "session.usage.updated" && meter) {
        const usage = meter.set(sid, totalOf(data))
        onEvent({ kind: "status", text: usageLine(usage), session, usage })
      }
      else if (type === "session.tool.input.started") names.set(data.id, data.name)
      else if (type === "session.tool.called") {
        const tool: AgentEvent = { kind: "tool", text: toolLine(names.get(data.id) ?? "tool", data.input), session }
        if (writing && sid === session) after.push(tool)
        else onEvent(tool)
      }
      else if (type === "permission.asked") {
        onEvent({ kind: "status", text: `permission refused: ${data.action ?? ""}`, session })
        refuse(`/api/session/${enc(sid)}/permission/${enc(data.id)}/reply`, "POST", { decision: "reject", message: "no one can approve in an unattended flow node" })
      } else if (type === "form.created") {
        onEvent({ kind: "status", text: "question refused", session })
        refuse(`/api/session/${enc(sid)}/form/${enc(data.form?.id ?? data.id)}`, "DELETE")
      }
    })
    return { ...stream, ended }
  }

  /** Wait until the session is idle after our prompt and give back the messages that followed it. */
  private async settle(target: Target, session: string, promptID: string, signal: AbortSignal): Promise<any[]> {
    const base = `/api/session/${enc(session)}`
    for (let empty = 0; ; empty++) {
      await call(target, "POST", `/api/experimental/session/${enc(session)}/wait`, undefined, signal).catch((e) => {
        if (!(e instanceof HttpError && e.status === 503)) throw e
      })
      const all: any[] = (await call(target, "GET", `${base}/context`, undefined, signal)).data
      const at = all.findIndex((m) => m.id === promptID)
      const after = at >= 0 ? all.slice(at + 1) : all
      // wait can return before the run has started; only an idle mark after the prompt ends it.
      if (after.at(-1)?.type === "idle") return after
      if (empty > 600) throw new ProviderError("no_reply", "the session went quiet without finishing", "agent")
      await sleep(200)
      if (signal.aborted) throw cancelled()
    }
  }

  private result(session: string, messages: any[], secrets: string[]): AgentResult {
    const idle = messages.at(-1)
    const assistant = messages.filter((m) => m.type === "assistant")
    const error = idle.error ?? assistant.at(-1)?.error
    if (idle.outcome === "failed" || error) throw fromValue(error, "the session failed", secrets)
    if (idle.outcome === "interrupted") throw new ProviderError("interrupted", "the session was interrupted", "agent")
    const usage = { input_tokens: 0, output_tokens: 0, cost_usd: 0 }
    for (const m of assistant) {
      usage.input_tokens += (m.tokens?.input ?? 0) + (m.tokens?.cache?.read ?? 0) + (m.tokens?.cache?.write ?? 0)
      usage.output_tokens += (m.tokens?.output ?? 0) + (m.tokens?.reasoning ?? 0)
      usage.cost_usd += m.cost ?? 0
    }
    const textOf = (m: any) => (m.content ?? []).filter((p: any) => p.type === "text").map((p: any) => p.text).join("")
    const last = assistant.map(textOf).filter(Boolean).at(-1) ?? ""
    const used = assistant.at(-1)?.model
    return { text: last, session, usage, ...(used ? { model: `${used.providerID}/${used.id}` } : {}) }
  }
}
