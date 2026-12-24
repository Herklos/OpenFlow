// The makers whose models opencode offers, for `independent_of`. The config's `families` come first.
import { familyOf } from "../../config.ts"
import type { FlowsConfig } from "../types.ts"

type Family = FlowsConfig["families"][number]

/** Matched as a substring of the whole `provider/model`, so a gateway takes the family of the model behind it. Order matters. */
const MAKERS: Record<string, string[]> = {
  // The aliases are what the claude command takes as --model.
  anthropic: ["claude", "sonnet", "opus", "haiku"],
  openai: ["gpt", "codex", "/o1", "/o3", "/o4"],
  google: ["gemini", "gemma"],
  xai: ["grok"],
  mistral: ["mistral", "mixtral", "codestral", "devstral", "magistral", "ministral", "pixtral", "voxtral"],
  qwen: ["qwen"],
  llama: ["llama"],
  deepseek: ["deepseek"],
  moonshot: ["kimi", "moonshot"],
  zhipu: ["glm-", "zhipu"],
  minimax: ["minimax"],
  cohere: ["cohere", "command-"],
  amazon: ["amazon.nova", "amazon.titan", "/nova-"],
  microsoft: ["/phi-", "microsoft.phi"],
  perplexity: ["sonar"],
  nvidia: ["nemotron"],
  ai21: ["jamba"],
  ibm: ["granite"],
}

export const families = (config: FlowsConfig): Family[] => [
  ...config.families,
  ...Object.entries(MAKERS).flatMap(([family, words]) => words.map((contains) => ({ contains, family }))),
]

/** Undefined for a model of no known maker. */
export function makerOf(model: string, config: FlowsConfig): string | undefined {
  const family = familyOf(model, families(config))
  return family.startsWith("unknown:") ? undefined : family
}
