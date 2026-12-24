// The agent's end of a gateway, and a project whose connection is the fake stdio server.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { AgentRequest } from "../../../src/flow/types.ts"
import { FAKE } from "../connect/helpers.ts"
import { project, until, type Fake } from "../run/helpers.ts"

export type Gateway = NonNullable<AgentRequest["gateway"]>

export async function rpc(gateway: Gateway, method: string, params: object = {}, signal?: AbortSignal) {
  const response = await fetch(gateway.url, {
    method: "POST", signal,
    headers: { authorization: `Bearer ${gateway.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
  if (!response.ok) throw new Error(`status ${response.status}`)
  const text = await response.text()
  return JSON.parse(text.startsWith("{") ? text : text.split("\n").findLast((l) => l.startsWith("data: "))!.slice(6)).result
}

export const names = async (gateway: Gateway): Promise<string[]> => (await rpc(gateway, "tools/list")).tools.map((t: { name: string }) => t.name)

export async function tool(gateway: Gateway, name: string, args: object = {}, signal?: AbortSignal): Promise<{ text: string; failed: boolean }> {
  const result = await rpc(gateway, "tools/call", { name, arguments: args }, signal)
  return { text: result.content[0].text, failed: result.isError === true }
}

/** An agent node `work` with these keys, held by the fake provider while the test acts as the agent. */
export function granted(keys: string, more: { config?: string; flows?: Record<string, string> } = {}) {
  let sent = ""
  const config = () => `secrets: { tok: { env: GATEWAY_TEST_TOKEN } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new, ${JSON.stringify(sent)}], env: { TOKEN: "\${{ secret.tok }}" } }
${more.config ?? ""}`
  const made = project({ demo: `version: 1\nnodes:\n  work: { type: agent, provider: fake, prompt: go, ${keys} }\n`, ...more.flows })
  sent = join(made.base, "calls.log")
  made.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config()}`)
  made.fake.script = () => "hang"
  return { ...made, received: () => (existsSync(sent) ? readFileSync(sent, "utf8").trim().split("\n") : []) }
}

export async function held(fake: Fake, attempt = 1): Promise<Gateway> {
  await until(() => fake.calls.length >= attempt && fake.held.length, 10_000)
  return fake.calls[attempt - 1]!.gateway!
}

export const events = (root: string, run: string): { type: string; data: Record<string, any> }[] =>
  readFileSync(join(root, ".flows", "runs", run, "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l))
