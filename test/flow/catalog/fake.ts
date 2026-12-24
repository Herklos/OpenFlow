// A fake `opencode` executable: `models`, and `serve` with the lists the catalog reads.
import { chmodSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const model = (providerID: string, id: string, extra: object = {}) => ({
  providerID, id, name: id, enabled: true, status: "active", capabilities: { tools: true },
  time: { released: 1 }, limit: { context: 200_000, output: 32_000 }, cost: [{ input: 3, output: 15 }], ...extra,
})

const method = (env: string) => [{ type: "key" }, { type: "env", names: [env] }]
export const integration = (id: string, env: string, signedIn: boolean) => ({
  id, name: id, methods: method(env), connections: signedIn ? [{ type: "credential", method: "oauth", label: "me" }] : [],
})

export type Offer = { models: object[]; integrations: object[] }

export const OFFER: Offer = {
  models: [
    model("anthropic", "claude-sonnet-9", { time: { released: 9 } }),
    model("anthropic", "claude-haiku-9", { time: { released: 10 } }),
    model("openai", "gpt-9", { time: { released: 8 } }),
    model("openrouter", "anthropic/claude-sonnet-9"),
    model("local", "llama", { cost: [] }),
  ],
  integrations: [integration("anthropic", "ANTHROPIC_API_KEY", true), integration("openai", "OPENAI_API_KEY", true), integration("openrouter", "OPENROUTER_API_KEY", false), integration("xai", "XAI_API_KEY", false)],
}

export function fakeOpencode(dir: string, offer: Offer = OFFER, version = "2.6.7"): string {
  const path = join(dir, "opencode-fake.mjs")
  const providers = [...new Set(offer.models.map((m) => (m as { providerID: string }).providerID))].map((id) => ({ id, name: id }))
  writeFileSync(path, `#!${process.execPath}
import { createServer } from "node:http"
const offer = ${JSON.stringify({ ...offer, providers })}
const args = process.argv.slice(2)
if (args[0] === "--version") console.log("${version}")
else if (args[0] === "models") console.log(offer.models.map((m) => m.providerID + "/" + m.id).join("\\n"))
else if (args[0] === "serve") {
  const data = { "/api/provider": offer.providers, "/api/model": offer.models, "/api/integration": offer.integrations }
  // The real one answers with empty lists until it has read its catalog.
  const ready = Date.now() + 400
  createServer((req, res) => {
    const listed = data[req.url.split("?")[0]]
    const found = listed && Date.now() < ready ? [] : listed
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(found ? { data: found } : {}))
  }).listen(Number(args[args.indexOf("--port") + 1]), "127.0.0.1")
} else process.exit(1)
`)
  chmodSync(path, 0o755)
  return path
}
