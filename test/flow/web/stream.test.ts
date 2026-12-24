import assert from "node:assert/strict"
import http from "node:http"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { sendGesture, startHost } from "../../../src/flow/host/index.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { until } from "../run/helpers.ts"
import { call, FLOW, project } from "./helpers.ts"

type Frame = { event: string; data: any }

function listen(web: { port: number; token: string }) {
  const frames: Frame[] = []
  let text = ""
  let pings = 0
  let status = 0
  const req = http.get({ hostname: "127.0.0.1", port: web.port, path: "/api/flow/stream", headers: { authorization: `Bearer ${web.token}` } }, (res) => {
    status = res.statusCode ?? 0
    res.on("data", (chunk) => {
      text += chunk
      let end: number
      while ((end = text.indexOf("\n\n")) >= 0) {
        const block = text.slice(0, end)
        text = text.slice(end + 2)
        if (block.startsWith(":")) { pings++; continue }
        const [event, data] = block.split("\n")
        frames.push({ event: event!.slice("event: ".length), data: JSON.parse(data!.slice("data: ".length)) })
      }
    })
  })
  req.on("error", () => {})
  return { frames, status: () => status, pings: () => pings, seen: (event: string) => frames.some((f) => f.event === event), close: () => req.destroy() }
}

test("the stream announces flows, the host and runs, and is capped", async () => {
  const p = project({ review: FLOW })
  const web = await startFlowWeb({ root: p.root, write: true, pingMs: 100 })
  after(() => web.close())
  const stream = listen(web)
  await until(() => stream.seen("hello"))
  writeFileSync(join(p.root, ".flows/flows/other.yaml"), FLOW)
  await until(() => stream.seen("flows"))
  await until(() => stream.pings() > 0)

  const host = await startHost({ root: p.root })
  after(() => host.close())
  await until(() => stream.frames.some((f) => f.event === "host" && f.data.running), 5000)
  const { run } = sendGesture(p.root, { type: "start", flow: "review", inputs: { topic: "x" } })
  await until(() => stream.frames.some((f) => f.event === "run" && f.data.id === run && f.data.status === "waiting"), 8000)
  const last = stream.frames.filter((f) => f.event === "run").at(-1)!
  assert.ok(last.data.seq > 0)

  const more = Array.from({ length: 19 }, () => listen(web))
  await until(() => more.every((s) => s.seen("hello")))
  assert.equal((await call(web, "/api/flow/stream")).status, 503)
  for (const s of more) s.close()
  stream.close()
})
