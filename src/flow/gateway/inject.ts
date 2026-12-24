// What a provider is handed so that it finds the gateway: a plugin for opencode, a config file for command providers.
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const stateDir = (root: string, name: string) => {
  const dir = join(root, ".flows", "state", name)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** The built bundle, else the source. */
function pluginModule(): string {
  const built = new URL("./flow-gateway-plugin.js", import.meta.url)
  return existsSync(fileURLToPath(built)) ? built.href : new URL("./plugin.ts", import.meta.url).href
}

/** opencode takes a plugin from its config only as a folder. */
export function withGatewayPlugin(root: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  let config: { plugins?: unknown[] } = {}
  if (env.OPENCODE_CONFIG_CONTENT) {
    // Comments or other things JSON cannot read: the person's config is left as it is.
    try { config = JSON.parse(env.OPENCODE_CONFIG_CONTENT) } catch { return env }
  }
  const dir = stateDir(root, "opencode-gateway")
  writeFileSync(join(dir, "package.json"), '{ "type": "module", "main": "./index.js" }\n')
  writeFileSync(join(dir, "index.js"), `export { default } from ${JSON.stringify(pluginModule())}\n`)
  return { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, plugins: [...(config.plugins ?? []), dir] }) }
}

/** The file `{mcp_config}` names, in the form `claude --mcp-config` reads. It holds the token, so it goes with the attempt. */
export function mcpConfig(root: string, gateway: { url: string; token: string }): { path: string; remove(): void } {
  const path = join(stateDir(root, "gateway"), `${randomBytes(6).toString("hex")}.json`)
  const server = { type: "http", url: gateway.url, headers: { Authorization: `Bearer ${gateway.token}` } }
  writeFileSync(path, JSON.stringify({ mcpServers: { openflow: server } }), { mode: 0o600 })
  return { path, remove: () => rmSync(path, { force: true }) }
}
