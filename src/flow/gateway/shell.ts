// The opencode side of the sandbox: every shell command of an agent is wrapped before it starts.
import { existsSync, lstatSync, realpathSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { boardRoot } from "../../root.ts"
import { effectiveSandboxDirs, ENV_NAME, protectedPaths, readDenies, sandboxEnv, sandboxStatus, shellEffect, wrapShell, type Rule, type SandboxOptions } from "../../sandbox.ts"
import { privatePaths } from "../connect/secrets.ts"
import { loadConfig } from "../def/index.ts"

const refusal = (message: string) => new Error(JSON.stringify({ error: "sandbox_unavailable", message }))

/** Variables the sandboxed shell keeps: the engine's and those the provider names as the node's own. */
const nodeEnv = (env: Record<string, string | undefined>): string[] =>
  ["OPENFLOW_*", ...(env.OPENFLOW_ENV ?? "").split(",").filter((n) => n !== "*" && ENV_NAME.test(n))]

/** Whether a file written at `path` ends up in `dir`: opencode follows links and judges the name it was given. */
function within(dir: string, path: string): boolean {
  for (let at = path; ; at = dirname(at)) {
    try {
      const real = realpathSync(at)
      return real === dir || real.startsWith(dir + sep)
    } catch {
      // A link that leads nowhere yet would be followed when the file is made.
      if (lstatSync(at, { throwIfNoEntry: false })) return false
      if (dirname(at) === at) return false
    }
  }
}

/** `dry` is the folder of a dry run: the only place its commands may write, without a network. */
export async function shellHooks(ctx: any, dry?: string): Promise<void> {
  const root = boardRoot(ctx.location.directory)
  const flowsDir = join(root, ".flows")
  const original = new Map<string, string>() // wrapped command -> the command the agent wrote

  await ctx.shell.hook("create.before", (e: any) => {
    if (!dry && !existsSync(flowsDir)) return
    let loaded: SandboxOptions & { env_allow: string[]; deny_read: string[]; allow_read: string[] } = loadConfig(root).config.sandbox
    if (dry) loaded = { ...loaded, network: "deny", only_write: dry }
    const status = sandboxStatus(loaded)
    if (status === "unavailable" || (dry && status === "off")) throw refusal(dry ? "A dry run needs the sandbox, and it is not usable on this host." : "The sandbox that keeps .flows/ read-only is not usable on this host.")
    if (status === "off") return
    loaded = { ...loaded, env_allow: [...loaded.env_allow, ...nodeEnv(e.env)] }
    if (dry) e.env.TMPDIR = dry
    for (const k of Object.keys(e.env)) if (k === "OPENCODE" || k.startsWith("OPENCODE_") || k.startsWith("OB_SB_")) e.env[k] = undefined
    const dirs = effectiveSandboxDirs([flowsDir, ...protectedPaths(root, process.env)])
    const denied = effectiveSandboxDirs(readDenies(process.env, [...loaded.deny_read, ...privatePaths(root)], loaded.allow_read).active)
    const command = e.command
    Object.assign(e.env, sandboxEnv(dirs, process.platform, denied, loaded))
    e.command = wrapShell(command, e.shell || "/bin/bash", dirs, process.platform, denied, loaded)
    original.set(e.command, command)
    if (original.size > 200) original.delete(original.keys().next().value!)
  })

  // opencode evaluates permissions on the wrapped command: judge the agent's shell rules on what it wrote.
  await ctx.permission.hook("evaluate", async (e: any) => {
    if (!Array.isArray(e.resources)) return
    if (dry && e.action === "edit" && e.effect === "ask") {
      if (e.resources.every((r: unknown) => within(dry, resolve(ctx.location.directory, String(r))))) e.effect = "allow"
      return
    }
    if (e.action !== "shell") return
    const own = e.resources.map((r: unknown) => original.get(String(r).trim()))
    if (!own.every((c: string | undefined) => c !== undefined)) return
    const rules: Rule[] = (await ctx.agent.get({ agentID: e.agent }).catch(() => undefined))?.data.permissions ?? []
    const effects = own.map((c: string) => shellEffect(rules, c))
    // The session of a dry run asks for every command, so one that is not wrapped is refused; this one is.
    if (effects.includes(undefined) && !dry) return
    e.effect = effects.includes("deny") ? "deny" : effects.includes("ask") ? "ask" : "allow"
    if (e.effect === "deny") e.message = "denied by the agent's shell rules"
  })
}
