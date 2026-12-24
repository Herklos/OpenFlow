// The models `init --models` writes: the newest tool-capable priced ones of each maker the catalog offers.
import type { FlowsConfig } from "../types.ts"
import { nextStep } from "./check.ts"
import { makerOf } from "./families.ts"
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
export type Pick = { picked?: Picked; notes: string[] }

export function pickModels(catalog: Catalog | undefined, choice: Choice, config: FlowsConfig): Pick {
  if (!catalog) return { notes: ["no model catalog could be read from opencode (is it installed and on PATH?)"] }
  if (catalog.source === "cli") return { notes: ["opencode listed model names only, without prices: pick them yourself from `openflow models`"] }
  const offer = (id: string) => catalog.providers.find((p) => p.id === id)
  const best = (id: string) => (offer(id)?.signed_in ? ranked(catalog.models.filter((m) => m.provider === id))[0] : undefined)
  if (choice !== "mixed") {
    const id = PROVIDER_OF[choice]
    const model = best(id)
    if (!model) {
      return { notes: [offer(id)?.signed_in ? `opencode offers no priced, tool-capable model of ${id}` : `not signed in to ${id}: ${nextStep(id, offer(id))}, then run this again`] }
    }
    return {
      picked: { builder: model, reviewer: model, writer: model },
      notes: [`builder and reviewer are both of one maker, so a review with independent_of is refused (same_family): sign in to a second one and use --models mixed`],
    }
  }
  const signed = catalog.providers.filter((p) => p.signed_in).map((p) => p.id)
  const ids = [...ORDER.filter((id) => signed.includes(id)), ...signed.filter((id) => !ORDER.includes(id))]
  const family = (m: ModelInfo) => makerOf(m.ref, config)
  // The first of each maker under each provider: one gateway can serve two families.
  const found = ids.flatMap((id) => {
    const all = offer(id)?.signed_in ? ranked(catalog.models.filter((m) => m.provider === id)) : []
    return all.filter((m, i) => all.findIndex((other) => family(other) === family(m)) === i)
  })
  const builder = found[0]
  if (!builder) return { notes: [`no provider is signed in with a priced, tool-capable model: ${nextStep("anthropic", offer("anthropic"))}`] }
  const other = found.find((m) => family(m) && family(m) !== family(builder))
  return {
    picked: { builder, reviewer: other ?? builder, writer: builder },
    notes: other ? [] : [`only ${builder.provider} is signed in, so builder and reviewer are of one maker and a review with independent_of is refused: sign in to a second provider`],
  }
}
