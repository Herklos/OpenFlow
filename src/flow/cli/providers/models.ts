// `models [provider]`: what a flow can name, with prices per million tokens and context sizes.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { catalogOf } from "../../catalog/cache.ts"
import { nextStep } from "../../catalog/check.ts"
import { CHOICES, pickModels, type Choice, type Pick } from "../../catalog/pick.ts"
import { editModels, withOneMaker } from "../../catalog/write.ts"
import { didYouMean } from "../../def/check.ts"
import { loadConfig } from "../../def/index.ts"
import { CliError, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { NO_CATALOG } from "./providers.ts"

const size = (n: number | undefined) => (!n ? "-" : n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`)
const dollars = (n: number) => `$${+n.toFixed(3)}`

/** What was picked, what that changed, and what is missing. */
export function sayPick(context: Context, root: string, pick: Pick) {
  if (!pick.picked) return pick.notes.forEach((note) => context.err(`warning: ${note}`))
  for (const [role, model] of Object.entries(pick.picked)) context.out(`model     ${role.padEnd(9)} ${model.ref}`)
  if (pick.said) context.out(`note      ${pick.said}`)
  else if (!pick.notes.length && loadConfig(root).config.independence === "model") {
    context.out("note      independence: model is still set in .flows/config.yaml: remove that line to ask a reviewer for another maker again")
  }
  for (const note of pick.notes) context.err(`warning: ${note}`)
}

/** `models pick`: the three names under `models:`, from what this machine is signed in to. */
async function pick(context: Context, root: string, choice: string) {
  if (!(CHOICES as readonly string[]).includes(choice)) throw new CliError(`models pick takes one of ${CHOICES.join(", ")}, got ${choice}`)
  const config = projectConfig(root)
  const name = config.default_provider ?? Object.keys(config.providers)[0]!
  if (config.providers[name]!.type === "command") throw new CliError(`models pick chooses opencode models, which the provider ${name} cannot run: write the names ${name} takes under models: in .flows/config.yaml`)
  const found = pickModels(await catalogOf(root, config), choice as Choice, config)
  if (!found.picked) throw new CliError(found.notes.join("\n"))
  const file = join(root, ".flows", "config.yaml")
  const edited = editModels(existsSync(file) ? readFileSync(file, "utf8") : "version: 1\n", found.picked)
  writeFileSync(file, found.independence ? withOneMaker(edited) : edited)
  sayPick(context, root, found)
  return 0
}

export const models: Command = async (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 2, USAGE.models)
  const root = projectRoot(context.cwd)
  if (args.args[0] === "pick") return pick(context, root, args.args[1] ?? "mixed")
  if (args.args.length > 1) throw new CliError(USAGE.models)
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
