// Asks opencode what it offers: the server's lists, else the names `opencode models` prints. No model is called.
import { readCredentialIndex, PROVIDER_ENV } from "../../credentials.ts"
import { modelsOffered } from "../../models.ts"
import { call, type Target } from "../providers/http.ts"
import { serve } from "../providers/serve.ts"
import type { FlowsConfig, ProviderConfig } from "../types.ts"
import type { Catalog, ModelInfo, ProviderOffer } from "./types.ts"

type Opencode = Extract<ProviderConfig, { type: "opencode" }>

/** The opencode a flow would use: the default provider when it is one, else the first. */
export function opencodeOf(config: FlowsConfig, env: NodeJS.ProcessEnv): { bin: string; url?: string; password?: string } {
  const all = Object.entries(config.providers).filter((e): e is [string, Opencode] => e[1].type === "opencode")
  const own = (all.find(([name]) => name === config.default_provider) ?? all[0])?.[1]
  const password = own?.password_env ? env[own.password_env] : undefined
  return { bin: own?.bin || env.OPENFLOW_OPENCODE_BIN || "opencode", ...(own?.url ? { url: own.url, password } : {}) }
}

const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined)
const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

function model(raw: any): ModelInfo | undefined {
  const provider = text(raw?.providerID)
  const id = text(raw?.id)
  if (!provider || !id || raw.enabled === false || (raw.type ?? "chat") !== "chat") return
  // The first entry without a context tier is the base price.
  const cost = list(raw.cost).find((c) => !c?.tier) ?? list(raw.cost)[0]
  const input = number(cost?.input)
  const output = number(cost?.output)
  const cached = number(cost?.cache?.read)
  return {
    ref: `${provider}/${id}`, provider, name: text(raw.name) ?? id, tools: raw.capabilities?.tools === true,
    ...(Array.isArray(raw.capabilities?.input) ? { inputs: raw.capabilities.input.map(String) } : {}),
    context: number(raw.limit?.context), output: number(raw.limit?.output), released: number(raw.time?.released), status: text(raw.status),
    ...(input !== undefined && output !== undefined ? { price: { input, output, ...(cached === undefined || cached === 0 ? {} : { cached }) } } : {}),
  }
}

/** Only named fields are kept: provider settings can hold a key. */
export function offers(providers: unknown, integrations: unknown, models: ModelInfo[]): ProviderOffer[] {
  const out = new Map<string, ProviderOffer>()
  const connected = new Map<string, any>(list(integrations).map((i) => [String(i?.id), i]))
  const add = (id: string, name: string, integration: any) => {
    const methods = list(integration?.methods)
    const env = [...new Set([...methods.filter((m) => m?.type === "env").flatMap((m) => list(m.names).map(String)), ...(PROVIDER_ENV[id] ?? [])])]
    const active = list(integration?.connections).find((c) => c?.status?.status !== "needs_auth")
    const how = active ? (active.type === "env" ? `env ${active.name}` : String(active.method ?? "key")) : undefined
    out.set(id, { id, name, env, login: !integration || methods.some((m) => m?.type !== "env"), signed_in: !!how, ...(how ? { how } : {}) })
  }
  for (const p of list(providers)) {
    const id = text(p?.id)
    if (!id) continue
    const integration = connected.get(text(p.integrationID) ?? id)
    add(id, text(p.name) ?? id, integration)
    const offer = out.get(id)!
    // Listed with models and nothing to connect: configured in opencode.json, or free to use.
    const open = !offer.signed_in && models.some((m) => m.provider === id) && (!list(integration?.methods).length || !!p.settings?.apiKey || id === "opencode")
    if (open) Object.assign(offer, { signed_in: true, how: p.settings?.apiKey ? "opencode config" : "no sign-in" })
  }
  for (const [id, integration] of connected) if (!out.has(id)) add(id, text(integration.name) ?? id, integration)
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id))
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** opencode answers before it has read its catalog: the lists are empty, then fill up. Read until they hold still. */
async function settled<T>(read: () => Promise<T>, size: (value: T) => number, timeoutMs: number): Promise<T> {
  const end = Date.now() + timeoutMs
  for (let last = -1; ;) {
    const value = await read()
    const now = size(value)
    if ((now > 0 && now === last) || Date.now() >= end) return value
    last = now
    await sleep(now ? 300 : 150)
  }
}

async function fromServer(root: string, target: Target, settleMs: number): Promise<Omit<Catalog, "at" | "bin" | "source">> {
  const where = `?location[directory]=${encodeURIComponent(root)}`
  const get = (path: string) => call(target, "GET", `${path}${where}`, undefined, AbortSignal.timeout(30_000)).then((r: any) => r?.data)
  const [providers, raw, integrations] = await settled(
    () => Promise.all([get("/api/provider"), get("/api/model"), get("/api/integration").catch(() => [])]),
    (lists) => lists.reduce((sum, l) => sum + list(l).length, 0), settleMs,
  )
  if (!Array.isArray(raw)) throw new Error("opencode listed no models")
  const fallback = await get("/api/model/default").catch(() => undefined)
  const models = raw.flatMap((m) => model(m) ?? []).sort((a, b) => a.ref.localeCompare(b.ref))
  const chosen = model(fallback)?.ref
  return { providers: offers(providers, integrations, models), models, ...(chosen ? { default: chosen } : {}) }
}

async function fromCli(bin: string, env: NodeJS.ProcessEnv): Promise<Omit<Catalog, "at" | "bin" | "source"> | undefined> {
  const names = await modelsOffered(bin, env)
  if (!names) return
  const signed = readCredentialIndex(bin, env)?.present
  const models = [...names].sort().map((ref) => ({ ref, provider: ref.split("/")[0]!, name: ref.slice(ref.indexOf("/") + 1), tools: true }))
  const providers = [...new Set(models.map((m) => m.provider))].map((id) => {
    const variable = PROVIDER_ENV[id]?.find((key) => env[key])
    const how = variable ? `env ${variable}` : signed?.has(id) ? "stored" : undefined
    return { id, name: id, env: [...(PROVIDER_ENV[id] ?? [])], login: true, signed_in: !!how, ...(how ? { how } : {}) }
  })
  return { providers, models }
}

export type ReadOptions = { env?: NodeJS.ProcessEnv; timeoutMs?: number; /** How long opencode may take to fill its lists. */ settleMs?: number }

/** Undefined when no opencode can be asked. */
export async function readCatalog(root: string, config: FlowsConfig, options: ReadOptions = {}): Promise<Catalog | undefined> {
  const env = { ...(options.env ?? process.env), OPENBOARD_RUNNER: "0" }
  const own = opencodeOf(config, env)
  const settleMs = options.settleMs ?? 10_000
  const done = (source: Catalog["source"], found: Omit<Catalog, "at" | "bin" | "source">): Catalog => ({ at: new Date().toISOString(), bin: own.url ?? own.bin, source, ...found })
  try {
    if (own.url) return done("server", await fromServer(root, { url: own.url, password: own.password }, settleMs))
    const server = await serve({ bin: own.bin, root, env, log: () => {}, timeoutMs: options.timeoutMs ?? 30_000 })
    try { return done("server", await fromServer(root, server, settleMs)) } finally { await server.stop() }
  } catch {
    const found = own.url ? undefined : await fromCli(own.bin, env)
    return found && done("cli", found)
  }
}
