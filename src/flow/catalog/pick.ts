// The models `init --models` writes: the newest tool-capable priced ones of each maker the catalog offers.
import type { FlowsConfig } from "../types.ts"
import { nextStep } from "./check.ts"
import { makerOf } from "./families.ts"
import { sameModel } from "./independence.ts"
import type { Catalog, ModelInfo } from "./types.ts"

export const CHOICES = ["claude", "xai", "openai", "mistral", "mixed"] as const
export type Choice = (typeof CHOICES)[number]

const PROVIDER_OF = { claude: "anthropic", xai: "xai", openai: "openai", mistral: "mistral" } as const
const ORDER = ["anthropic", "openai", "xai", "mistral", "google"]
/** Small, narrow or special-purpose variants are not what a builder should run on. */
const SIDE = /(nano|mini\b|-mini|tiny|lite|small|haiku|flash|fast|embed|image|audio|voice|realtime|tts|transcribe|guard|moderation|search|ocr|-pro\b)/i
const DATED = /[-@](\d{8}|\d{4}-\d{2}-\d{2})$/

/** Newest first; side variants and dated copies of a model go last. */
function ranked(models: ModelInfo[]): ModelInfo[] {
  const side = (m: ModelInfo) => (SIDE.test(m.ref.slice(m.provider.length)) ? 1 : 0)
  return models.filter((m) => m.tools && m.price && (m.status ?? "active") === "active").sort((a, b) =>
    side(a) - side(b) || (b.released ?? 0) - (a.released ?? 0) || Number(DATED.test(a.ref)) - Number(DATED.test(b.ref))
    || b.price!.output - a.price!.output || a.ref.localeCompare(b.ref))
}

export type Picked = { builder: ModelInfo; reviewer: ModelInfo; writer: ModelInfo }
/** `independence` is what the config must say for the picks to work; `said` tells a person what that changes. */
export type Pick = { picked?: Picked; notes: string[]; independence?: "model"; said?: string }

/** Said wherever one maker's models review each other. */
export const oneMakerWords = (maker: string) =>
  `only ${maker} is used, so builder and reviewer are two models of one maker. independence: model is set in .flows/config.yaml: a step with independent_of now accepts another model of the same maker, never the same model. To ask for another maker again, remove that line, sign in to a second provider and run \`openflow models pick\``

/** The builder and the best other model, when there is no second maker. */
function oneMaker(builder: ModelInfo, others: ModelInfo[], maker: string): Pick {
  const reviewer = others.find((m) => !sameModel(m.ref, builder.ref))
  if (reviewer) return { picked: { builder, reviewer, writer: builder }, notes: [], independence: "model", said: oneMakerWords(maker) }
  return {
    picked: { builder, reviewer: builder, writer: builder },
    notes: [`${maker} offers only one model with tools and a price (${builder.ref}), and a review needs a second one, so a step with independent_of is refused: sign in to another provider (\`openflow providers\` shows how), then run \`openflow models pick\``],
  }
}

export function pickModels(catalog: Catalog | undefined, choice: Choice, config: FlowsConfig): Pick {
  if (!catalog) return { notes: ["no model catalog could be read from opencode (is it installed and on PATH?)"] }
  if (catalog.source === "cli") return { notes: ["opencode listed model names only, without prices: pick them yourself from `openflow models`"] }
  const offer = (id: string) => catalog.providers.find((p) => p.id === id)
  const usable = (id: string) => (offer(id)?.signed_in ? ranked(catalog.models.filter((m) => m.provider === id)) : [])
  if (choice !== "mixed") {
    const id = PROVIDER_OF[choice]
    const [model, ...rest] = usable(id)
    if (!model) {
      return { notes: [offer(id)?.signed_in ? `opencode offers no priced, tool-capable model of ${id}` : `not signed in to ${id}: ${nextStep(id, offer(id))}, then run this again`] }
    }
    return oneMaker(model, rest, id)
  }
  // opencode offers some models of its own for nothing, with no sign-in: they are no second maker
  // of a person who signed in elsewhere.
  const unasked = (m: ModelInfo) => m.provider === "opencode" && !m.price!.input && !m.price!.output
  const own = catalog.providers.some((p) => p.signed_in && usable(p.id).some((m) => !unasked(m)))
  const signed = catalog.providers.filter((p) => p.signed_in && !(own && usable(p.id).every(unasked))).map((p) => p.id)
  const ids = [...ORDER.filter((id) => signed.includes(id)), ...signed.filter((id) => !ORDER.includes(id))]
  const family = (m: ModelInfo) => makerOf(m.ref, config)
  // The first of each maker under each provider: one gateway can serve two families.
  const found = ids.flatMap((id) => {
    const all = usable(id).filter((m) => !(own && unasked(m)))
    return all.filter((m, i) => all.findIndex((other) => family(other) === family(m)) === i)
  })
  // Two makers can only be told apart when both are known.
  const known = found.filter((m) => family(m))
  const builder = known[0] ?? found[0]
  if (!builder) return { notes: [`no provider is signed in with a priced, tool-capable model: ${nextStep("anthropic", offer("anthropic"))}`] }
  const other = known.find((m) => family(m) !== family(builder))
  if (other) return { picked: { builder, reviewer: other, writer: builder }, notes: [] }
  // The builder's own provider first, then the same maker behind a gateway.
  const rest = [...usable(builder.provider), ...ranked(ids.flatMap(usable))]
  return oneMaker(builder, rest, family(builder) ?? builder.provider)
}
