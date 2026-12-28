// What this machine's opencode offers. Never holds a key: only what is safe to print.
export type ModelInfo = {
  /** `provider/model`; a gateway's model id has more slashes. */
  ref: string
  provider: string
  name: string
  context?: number
  output?: number
  /** US dollars per million tokens. Absent: no known price. */
  /** `cached`: input the provider had cached, when it has a price of its own. */
  price?: { input: number; output: number; cached?: number }
  tools: boolean
  /** What it takes: `text`, `image`. Absent: not known. */
  inputs?: string[]
  /** Milliseconds since 1970. */
  released?: number
  status?: string
}
export type ProviderOffer = {
  id: string
  name: string
  signed_in: boolean
  /** `key`, `oauth`, `env NAME` or `no sign-in`. */
  how?: string
  /** Environment variables that sign in. */
  env: string[]
  /** `opencode auth login` can ask for it. */
  login: boolean
}
/** `cli`: only the model names could be read, with no prices. */
export type Catalog = { at: string; bin: string; source: "server" | "cli"; providers: ProviderOffer[]; models: ModelInfo[]; default?: string }

export type Price = "priced" | "free" | "unknown"

export function priceOf(catalog: Catalog | undefined, ref: string | undefined): Price {
  const price = catalog?.models.find((m) => m.ref === ref)?.price
  if (!price) return "unknown"
  return price.input > 0 || price.output > 0 ? "priced" : "free"
}
