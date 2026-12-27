import type { AgentProvider, FlowsConfig } from "../types.ts"
import { CommandProvider } from "./command.ts"
import { MockProvider } from "./mock.ts"
import { registerKeys } from "./errors.ts"
import { OpencodeProvider } from "./opencode.ts"

export { listSkills, skillText } from "./skills.ts"

/** Nothing starts here: an opencode server is launched on the first run that needs it. */
export function createProviders(config: FlowsConfig, opts: { root: string; env?: NodeJS.ProcessEnv; log?: (line: string) => void }): Map<string, AgentProvider> {
  const shared = { root: opts.root, env: opts.env ?? process.env, log: opts.log ?? (() => {}) }
  registerKeys(shared.env)
  return new Map(Object.entries(config.providers).map(([name, p]): [string, AgentProvider] => {
    if (p.type === "opencode") return [name, new OpencodeProvider(name, p, shared)]
    if (p.type === "command") return [name, new CommandProvider(name, p, { ...shared, sandbox: config.sandbox })]
    if (p.type === "mock") return [name, new MockProvider(name, p, shared)]
    throw new Error(`providers.${name}: unknown type ${(p as { type: unknown }).type}`)
  }))
}
