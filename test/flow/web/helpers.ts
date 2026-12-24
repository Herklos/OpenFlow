import http from "node:http"
import { after } from "node:test"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { project } from "../run/helpers.ts"

export { project }

export const FLOW = `version: 1
title: Review
inputs:
  topic: { type: string, required: true }
nodes:
  draft: { type: agent, provider: fake, prompt: "Write about {{ inputs.topic }}" }
  ask: { type: human, prompt: "Ship {{ inputs.topic }}?" }
edges:
  - draft -> ask
`

export async function serve(root: string, write = true) {
  const web = await startFlowWeb({ root, write, version: "9.9.9" })
  after(() => web.close())
  return web
}

export type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string; json: any }
export type CallOptions = { method?: string; headers?: Record<string, string | undefined>; body?: unknown; raw?: string }

/** A request as the page sends it; pass a header as undefined to leave it out. */
export function call(web: { port: number; token: string }, path: string, options: CallOptions = {}): Promise<Answer> {
  const method = options.method ?? "GET"
  const body = options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body))
  const given: Record<string, string | undefined> = {
    host: `127.0.0.1:${web.port}`,
    authorization: `Bearer ${web.token}`,
    ...(method === "GET" ? {} : { origin: `http://127.0.0.1:${web.port}`, "content-type": "application/json" }),
    ...options.headers,
  }
  const headers = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) as Record<string, string>
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port: web.port, path, method, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on("data", (chunk) => chunks.push(chunk))
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8")
        let json: any
        try { json = JSON.parse(text) } catch { json = undefined }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text, json })
      })
    })
    req.on("error", reject)
    req.end(body)
  })
}
