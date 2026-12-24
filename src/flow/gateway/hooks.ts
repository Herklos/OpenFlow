// The opencode side: a session whose metadata names a gateway gets that gateway's tools, and no other session does.
// opencode's registry is shared by a whole folder, so each request is cut down to the tools of its own session.
import type { Json } from "../types.ts"

type Gateway = { url: string; token: string }
type Info = { name: string; description: string; inputSchema: Record<string, Json> }

/** `timeout: false` is for Bun, which opencode runs on: a call may wait for a person. */
async function rpc(gateway: Gateway, method: string, params: object, signal?: AbortSignal): Promise<any> {
  const response = await fetch(gateway.url, {
    method: "POST", signal, timeout: false,
    headers: { authorization: `Bearer ${gateway.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  } as RequestInit)
  if (!response.ok) throw new Error(`the gateway answered ${response.status}: the attempt these tools belong to is over`)
  const text = await response.text()
  const data = text.startsWith("{") ? text : text.split("\n").findLast((line) => line.startsWith("data: "))?.slice(6)
  if (!data) throw new Error("the gateway closed before it answered: the attempt may have ended")
  const message = JSON.parse(data)
  if (message.error) throw new Error(message.error.message)
  return message.result
}

export async function gatewayHooks(ctx: any): Promise<void> {
  const registered = new Map<string, Info>()
  const lists = new Map<string, Promise<Info[]>>()

  const gatewayOf = async (sessionID: string): Promise<Gateway | undefined> => {
    const session = await ctx.session.get({ sessionID }).catch(() => undefined)
    const found = (session?.data ?? session)?.metadata?.openflow?.gateway
    return typeof found?.url === "string" && typeof found.token === "string" ? found : undefined
  }

  const granted = async (sessionID: string): Promise<Info[]> => {
    const gateway = await gatewayOf(sessionID)
    if (!gateway) return []
    let list = lists.get(gateway.token)
    if (!list) {
      list = rpc(gateway, "tools/list", {}, AbortSignal.timeout(60_000)).then((r) => r.tools as Info[])
      lists.set(gateway.token, list)
      list.catch(() => lists.delete(gateway.token))
      if (lists.size > 100) lists.delete(lists.keys().next().value!)
    }
    return list.catch(() => [])
  }

  const execute = (name: string) => async (input: unknown, context: any) => {
    const gateway = await gatewayOf(context.sessionID)
    if (!gateway) throw new Error(`${name} is not a tool of this session`)
    const result = await rpc(gateway, "tools/call", { name, arguments: input ?? {} }, context.signal)
    const text = (result.content ?? []).map((part: { text?: string }) => part.text ?? "").join("\n")
    if (result.isError) throw new Error(text)
    return { content: text }
  }

  await ctx.tool.transform((editor: any) => {
    for (const tool of registered.values())
      editor.add({ name: tool.name, description: tool.description, input: tool.inputSchema, options: { codemode: false }, execute: execute(tool.name) })
  })

  await ctx.session.hook("prompt", async (e: any) => {
    const fresh = (await granted(e.sessionID)).filter((tool) => JSON.stringify(registered.get(tool.name)) !== JSON.stringify(tool))
    for (const tool of fresh) registered.set(tool.name, tool)
    if (fresh.length) await ctx.tool.reload()
  })

  await ctx.session.hook("context", async (e: any) => {
    const mine = new Map((await granted(e.sessionID)).map((tool) => [tool.name, tool]))
    for (const name of registered.keys()) {
      const tool = mine.get(name)
      if (tool) e.tools[name] = { description: tool.description, input: tool.inputSchema }
      else delete e.tools[name]
    }
  })
}
