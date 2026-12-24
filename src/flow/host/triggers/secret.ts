// Where a secret's value comes from. The one place to change when .flows/secrets.env is read too.
import type { FlowsConfig } from "../../types.ts"

export function secretValue(config: FlowsConfig, name: string): string | undefined {
  const entry = config.secrets && Object.hasOwn(config.secrets, name) ? config.secrets[name] : undefined
  return entry ? process.env[entry.env] || undefined : undefined
}
