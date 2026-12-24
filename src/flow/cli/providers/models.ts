// `models [provider]`: what a flow can name, with prices per million tokens and context sizes.
import { catalogOf } from "../../catalog/cache.ts"
import { nextStep } from "../../catalog/check.ts"
import { didYouMean } from "../../def/check.ts"
import { CliError, parse, projectConfig, projectRoot, USAGE, type Command } from "../common.ts"
import { NO_CATALOG } from "./providers.ts"

const size = (n: number | undefined) => (!n ? "-" : n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`)
const dollars = (n: number) => `$${+n.toFixed(3)}`

export const models: Command = async (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 1, USAGE.models)
  const root = projectRoot(context.cwd)
  const catalog = await catalogOf(root, projectConfig(root))
  if (!catalog) throw new CliError(NO_CATALOG)
  const [provider] = args.args
  const found = catalog.models.filter((m) => !provider || m.provider === provider)
  if (args.flag("json")) {
    context.out(JSON.stringify({ models: found }))
    return 0
  }
  if (!found.length) {
    if (!provider) throw new CliError(`opencode offers no model: ${nextStep("anthropic")}`)
    const offer = catalog.providers.find((p) => p.id === provider)
    if (!offer) throw new CliError(`opencode has no provider "${provider}"${didYouMean(provider, catalog.providers.map((p) => p.id))}`)
    throw new CliError(offer.signed_in ? `opencode lists no model of ${provider}` : `not signed in to ${provider}: ${nextStep(provider, offer)}`)
  }
  const width = Math.min(60, Math.max(...found.map((m) => m.ref.length)))
  context.out(`${"model".padEnd(width)}  ${"$/M in".padStart(8)}  ${"$/M out".padStart(8)}  context`)
  for (const m of found) {
    const price = m.price ? [dollars(m.price.input), dollars(m.price.output)] : ["?", "?"]
    context.out(`${m.ref.padEnd(width)}  ${price[0]!.padStart(8)}  ${price[1]!.padStart(8)}  ${size(m.context).padStart(7)}${m.tools ? "" : "  no tools"}`)
  }
  if (found.some((m) => !m.price)) context.out("?: no known price. Under a daily cap such a model asks before its first attempt of the day.")
  return 0
}
