// Where secrets come from: the environment, else .flows/secrets.env.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { phonePaths } from "../phone/place.ts"
import type { FlowsConfig } from "../types.ts"
import { MIN_SECRET, register } from "./mask.ts"

export const SECRETS_FILE = ".flows/secrets.env"

export const secretsPath = (root: string) => join(root, ".flows", "secrets.env")

/** What no agent, script or converter reads: the secrets, and the keys of the paired phones. */
export const privatePaths = (root: string) => [secretsPath(root), ...phonePaths(root)]

/** `NAME=value` lines; `#` starts a comment line; matching quotes around a value are dropped. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line)
    if (!match) continue
    const value = match[2]!.trim()
    const quoted = /^(["'])(.*)\1$/.exec(value)
    out[match[1]!] = quoted ? quoted[2]! : value
  }
  return out
}

function fileValues(root: string): Record<string, string> {
  try { return parseEnvFile(readFileSync(secretsPath(root), "utf8")) } catch { return {} }
}

export type SecretState = { name: string; env: string } & ({ value: string } | { problem: string })

/** Reads every declared secret and remembers its value for masking. */
export function secretStates(root: string, config: Pick<FlowsConfig, "secrets">): SecretState[] {
  const declared = Object.entries(config.secrets ?? {})
  if (!declared.length) return []
  const file = fileValues(root)
  return declared.map(([name, { env }]): SecretState => {
    // Both are remembered: a script may print the one that is not used.
    for (const found of [process.env[env], file[env]]) if (found) register(found.trim())
    const value = (process.env[env] || file[env] || "").trim()
    if (!value) return { name, env, problem: `is not set: put ${env} in the environment or in ${SECRETS_FILE}` }
    if (value.length < MIN_SECRET) return { name, env, problem: `is shorter than ${MIN_SECRET} characters, so it cannot be masked and is not used: check ${env}` }
    return { name, env, value }
  })
}

/** Every declared secret with a made-up value, for what must not hold a real one. */
export const standInSecrets = (config: Pick<FlowsConfig, "secrets">): SecretState[] =>
  Object.entries(config.secrets ?? {}).map(([name, { env }]) => ({ name, env, value: "test-secret" }))

export function secretProblem(state: SecretState): string | undefined {
  return "problem" in state ? `secret "${state.name}" ${state.problem}` : undefined
}

/** The usable value of one declared secret. */
export function secretValue(root: string, config: Pick<FlowsConfig, "secrets">, name: string): string | undefined {
  const state = secretStates(root, config).find((s) => s.name === name)
  return state && "value" in state ? state.value : undefined
}
