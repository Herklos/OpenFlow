// `providers` and `providers check`: what can be called, and whether a sign-in works. No model is called.
import { authReports, readStoredCredentials, type AuthFetch } from "../../../auth-check.ts"
import { catalogOf } from "../../catalog/cache.ts"
import { nextStep } from "../../catalog/check.ts"
import type { Catalog, ProviderOffer } from "../../catalog/types.ts"
import { loadFlows } from "../../def/index.ts"
import { providersUsed } from "../../limits/table.ts"
import { createProviders } from "../../providers/index.ts"
import type { FlowsConfig } from "../../types.ts"
import { list, resume } from "../../run/suspend/index.ts"
import { resumeProvider, suspendedNote } from "./suspended.ts"
import { CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"

/** Shown even when not signed in. */
const MAIN_ONES = ["anthropic", "xai", "openai", "mistral"]

export async function checks(root: string, config: FlowsConfig): Promise<{ name: string; type: string; model?: string; problems: string[] }[]> {
  const providers = createProviders(config, { root })
  try {
    return await Promise.all([...providers].map(async ([name, provider]) => {
      let problems: string[]
      try { problems = (await provider.check?.()) ?? [] } catch (e) { problems = [(e as Error).message] }
      return { name, type: config.providers[name]!.type, model: config.providers[name]!.model, problems }
    }))
  } finally {
    await Promise.allSettled([...providers.values()].map((p) => p.close?.()))
  }
}

export const NO_CATALOG = "no model catalog could be read from opencode: install opencode, or set providers.opencode.bin in .flows/config.yaml"

function offerLine(offer: ProviderOffer, catalog: Catalog): string {
  const models = catalog.models.filter((m) => m.provider === offer.id)
  if (!offer.signed_in) return `  ${offer.id.padEnd(16)} not signed in: ${nextStep(offer.id, offer)}`
  const priced = models.filter((m) => m.price).length
  const prices = catalog.source === "cli" ? "prices not known" : priced === models.length ? "prices known" : `prices known for ${priced}`
  return `  ${offer.id.padEnd(16)} signed in (${offer.how ?? "yes"}), ${models.length} model${models.length === 1 ? "" : "s"}, ${prices}`
}

function listed(context: Context, catalog: Catalog, all: boolean, wanted: Set<string>, held: Map<string, string>): void {
  const known = new Set(catalog.providers.map((p) => p.id))
  const offers = [...catalog.providers, ...MAIN_ONES.filter((id) => !known.has(id)).map((id): ProviderOffer => ({ id, name: id, signed_in: false, env: [], login: true }))]
    .sort((a, b) => Number(b.signed_in) - Number(a.signed_in) || a.id.localeCompare(b.id))
  const shown = offers.filter((p) => all || p.signed_in || MAIN_ONES.includes(p.id) || wanted.has(p.id) || held.has(p.id))
  context.out(`opencode offers (${catalog.bin}):`)
  for (const offer of shown) {
    context.out(`${offerLine(offer, catalog)}${held.has(offer.id) ? `  ${held.get(offer.id)}` : ""}`)
    held.delete(offer.id)
  }
  if (shown.length < offers.length) context.out(`  and ${offers.length - shown.length} more not signed in: openflow providers --all`)
  if (catalog.source === "cli") context.out("  only the model names could be read from this opencode, so caps treat its models as having no price")
}

export async function check(context: Context, root: string, id: string | undefined, fetchImpl?: AuthFetch): Promise<number> {
  const config = projectConfig(root)
  const catalog = await catalogOf(root, config)
  const signed = catalog?.providers.filter((p) => p.signed_in).map((p) => p.id) ?? []
  const used = providersUsed(config, loadFlows(root, config), catalog?.default).filter((u) => u.provider && config.providers[u.adapter]?.type === "opencode").map((u) => u.provider)
  const held = list(root).map((s) => s.provider)
  const ids = id ? [id] : [...new Set([...signed, ...used, ...held])].sort()
  if (!ids.length) {
    context.out(catalog ? `no provider is signed in: ${nextStep("anthropic")}` : NO_CATALOG)
    return 1
  }
  const creds = readStoredCredentials(root, process.env, ids).filter((c) => ids.includes(c.provider.toLowerCase()))
  const reports = await authReports(creds, fetchImpl)
  let failed = false
  for (const name of ids) {
    const found = reports.find((r) => r.provider.toLowerCase() === name)
    const offer = catalog?.providers.find((p) => p.id === name)
    if (found) {
      failed ||= found.level === "warn"
      context.out(`${found.level.padEnd(4)}  ${found.detail}`)
      if (found.level === "ok" && resume(root, name)) context.out(`ok    ${name} is in use again`)
    } else if (offer?.how === "no sign-in") context.out(`info  ${name} needs no sign-in`)
    else if (offer?.signed_in) context.out(`info  ${name} credential not checked: opencode holds this sign-in (${offer.how}) and there is no free check for it`)
    else {
      failed = true
      context.out(`warn  ${name} is not signed in: ${nextStep(name, offer)}`)
    }
  }
  return failed ? 1 : 0
}

export const providers: Command = async (context, argv) => {
  const args = parse(argv, { all: "boolean", json: "boolean" }, 0, 2, USAGE.providers)
  const root = projectRoot(context.cwd)
  const [action, id] = args.args
  if (action === "resume") return resumeProvider(context, root, id)
  if (action !== undefined) {
    if (action !== "check") throw new CliError(`usage: openflow ${USAGE.providers}`)
    return check(context, root, id)
  }
  const config = projectConfig(root)
  const [found, catalog] = await Promise.all([checks(root, config), catalogOf(root, config)])
  const suspended = list(root)
  if (args.flag("json")) {
    context.out(JSON.stringify({ configured: found, offered: catalog?.providers ?? [], suspended }))
    return found.some((p) => p.problems.length) ? 1 : 0
  }
  // Each suspension is shown on the first line that names its provider, or else on its own.
  const held = new Map(suspended.map((s) => [s.provider, suspendedNote(s)]))
  context.out("configured in .flows/config.yaml:")
  for (const p of found) {
    const note = held.get(p.name)
    held.delete(p.name)
    context.out(`  ${p.name.padEnd(16)} ${p.type.padEnd(9)} ${p.model ?? ""}${p.name === config.default_provider ? "  (default)" : ""}${note ? `  ${note}` : p.problems.length ? "" : "  ok"}`)
    for (const problem of p.problems) context.out(`    ${oneLine(problem, 500)}`)
  }
  context.out("")
  if (catalog) listed(context, catalog, args.flag("all"), new Set(providersUsed(config, loadFlows(root, config)).map((u) => u.provider)), held)
  else context.out(NO_CATALOG)
  for (const [name, note] of held) context.out(`  ${name.padEnd(16)} ${note}`)
  if (suspended.length) context.out(`\nopenflow providers resume <id> puts a suspended provider back in use`)
  return found.some((p) => p.problems.length) ? 1 : 0
}
