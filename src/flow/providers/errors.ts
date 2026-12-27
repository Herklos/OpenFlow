import { extractCause, sanitizeProviderText } from "../../cause.ts"
import { mask, register } from "../connect/mask.ts"
import { ProviderError } from "../types.ts"

const KEY_NAME = /(API_?KEY|ACCESS_KEY|TOKEN|SECRET|PASSWORD)$/i
// A key signed in through opencode is not known here, only its shape.
const KEY_SHAPE = /\b(?:(?:sk|xai|gsk|grok|pplx|key|tok|ghp|glpat|hf)[-_]|AIza)(?=[\w-]*\d)[\w-]{20,}/g

/** A provider can quote the key it refuses, and an agent can print it: neither may reach a journal or a log. A short value is left: a word such as `postgres` would be masked everywhere. */
export function registerKeys(env: NodeJS.ProcessEnv): void {
  for (const [name, value] of Object.entries(env)) if (value && value.trim().length >= 16 && KEY_NAME.test(name)) register(value.trim())
}

export const clean = (text: string, secrets: string[] = []): string => {
  let out = text
  for (const s of secrets) if (s.length >= 6) out = out.split(s).join("[redacted]")
  return sanitizeProviderText(mask(out).replace(KEY_SHAPE, "[redacted]"), 600)
}

/** Values a node set: redacted from error text. The engine's own OPENFLOW_* names are not secrets. */
export const nodeSecrets = (env: Record<string, string>): string[] =>
  Object.entries(env).filter(([name]) => !name.startsWith("OPENFLOW_")).map(([, value]) => value)

export const cancelled = () => new ProviderError("cancelled", "the request was cancelled", "agent", false)

const PROVIDER_KINDS = new Set(["quota", "auth", "model_unavailable", "provider_error"])

/** An error object from opencode or a JSON result: `provider` moves on to the next fallback model. */
export function fromValue(value: unknown, message: string, secrets: string[] = []): ProviderError {
  const cause = extractCause(value)
  if (cause && PROVIDER_KINDS.has(cause.kind))
    return new ProviderError(cause.kind, clean(cause.message, secrets), "provider", cause.kind !== "auth")
  return fromText(cause?.message ?? message, secrets)
}

const TEXT: [string, RegExp][] = [
  ["quota", /rate.?limit(ed| exceeded| reached)?\b|quota|usage limit|insufficient (credit|balance|funds)|credit balance|\b(status|http|error)\W{0,8}429\b|too many requests/i],
  ["auth", /unauthori[sz]ed|invalid.{0,10}api.?key|authentication[ _](error|failed)|not logged in|please (log ?in|run .{0,20}login)|(token|credentials?|login) (has )?expired|invalid_grant|\b(status|http|error)\W{0,8}40[13]\b/i],
  ["model_unavailable", /model[^\n]{0,80}(not found|unavailable|not available|does not exist|not supported)|unknown model|invalid model|model_not_found/i],
  ["provider_error", /overloaded|internal server error|service unavailable|bad gateway|gateway timeout|\b(status|http|error)\W{0,8}5\d\d\b/i],
]

export function fromText(text: string, secrets: string[] = [], code = "agent_error"): ProviderError {
  const message = clean(text, secrets) || code
  const hit = TEXT.find(([, re]) => re.test(text))
  return hit ? new ProviderError(hit[0], message, "provider", hit[0] !== "auth") : new ProviderError(code, message)
}
