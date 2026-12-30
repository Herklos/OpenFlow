// The `http` and `tool` nodes.
import { at, didYouMean, type Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import { outputSchema } from "../def/spec.ts"
import { segments } from "../def/template.ts"
import type { HttpNode, Json, NodeBase, ToolNode } from "../types.ts"
import { readPages } from "./pages.ts"

export const HTTP_KEYS = ["connection", "method", "url", "query", "headers", "body", "files", "body_file", "output_as", "output", "ok_status", "pages"]
export const TOOL_KEYS = ["connection", "tool", "arguments", "effect", "output"]

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const

export const isWrite = (node: { type: string; method?: string; effect?: string }): boolean =>
  node.type === "http" ? node.method !== "GET" && node.method !== "HEAD" : node.type === "tool" && node.effect !== "read"

/** A secret is read whole, by a declared name: anything computed from it would escape masking. */
function checkSecrets(ctx: NodeContext, path: string, value: Json): boolean {
  if (Array.isArray(value)) return value.map((item, i) => checkSecrets(ctx, at(path, i), item)).includes(true)
  if (isObject(value)) return Object.entries(value).map(([key, item]) => checkSecrets(ctx, at(path, key), item)).includes(true)
  if (typeof value !== "string" || !value.includes("{{")) return false
  let found = false
  try {
    for (const part of segments(value)) {
      if (!("expr" in part)) continue
      const ref = references(part.expr).find((r) => r === "secret" || r.startsWith("secret."))
      if (ref === undefined) continue
      found = true
      const name = ref.slice("secret.".length)
      if (part.expr !== ref || !name) ctx.problems.error(path, "write a secret on its own, as ${{ secret.name }}")
      else if (!Object.hasOwn(ctx.config.secrets ?? {}, name)) ctx.problems.error(path, `unknown secret "${name}": declare it under \`secrets:\` in .flows/config.yaml`)
    }
  } catch { /* checkTemplate reports it */ }
  return found
}

/** The `env` of a script: the only place of it that may read a secret. */
export function withSecrets(ctx: NodeContext, path: string, env: Record<string, string>, item: boolean): Record<string, string> {
  checkTemplate(ctx, at(path, "env"), env, { item, secret: true })
  checkSecrets(ctx, at(path, "env"), env)
  return env
}

function connectionName(ctx: NodeContext, reader: Reader, type: "http" | "mcp"): string | undefined {
  const name = reader.string("connection")
  if (name === undefined) return
  const all = ctx.config.connections ?? {}
  const path = at(reader.path, "connection")
  const found = Object.hasOwn(all, name) ? all[name] : undefined
  if (!found) ctx.problems.error(path, `unknown connection "${name}"${didYouMean(name, Object.keys(all))}: declare it under \`connections:\` in .flows/config.yaml`)
  else if (found.type !== type) ctx.problems.error(path, `"${name}" is an ${found.type} connection; this node needs an ${type} one`)
  return name
}

export function parseConnectNode(ctx: NodeContext, type: "http" | "tool", reader: Reader, base: NodeBase, item: boolean): HttpNode | ToolNode {
  const { problems } = ctx
  const path = reader.path
  const template = <T extends Json>(key: string, value: T, secret = false): T => {
    checkTemplate(ctx, at(path, key), value, { item, secret })
    return value
  }
  const required = (key: string): string => {
    const value = reader.string(key)
    if (value === undefined && reader.get(key) === undefined) problems.error(at(path, key), "is required")
    return value ?? ""
  }
  const schema = reader.get("output") === undefined ? undefined : outputSchema(problems, at(path, "output"), reader.get("output")!)
  const settle = <T extends HttpNode | ToolNode>(node: T): T => {
    if (reader.get("on_interrupt") === undefined) node.on_interrupt = isWrite(node) ? "ask" : "rerun"
    if (schema) node.output = schema
    return node
  }

  if (type === "tool") {
    if (reader.get("connection") === undefined) problems.error(at(path, "connection"), "is required")
    const node: ToolNode = { ...base, type, connection: connectionName(ctx, reader, "mcp") ?? "", tool: required("tool"), arguments: template("arguments", reader.object("arguments") ?? {}) }
    const effect = reader.oneOf("effect", ["read", "write"] as const)
    if (effect) node.effect = effect
    return settle(node)
  }

  const raw = reader.get("method")
  const method = typeof raw === "string" ? (raw.toUpperCase() as HttpNode["method"]) : "GET"
  if (raw !== undefined && !METHODS.includes(method)) problems.error(at(path, "method"), `must be one of ${METHODS.join(", ")}`)
  const url = required("url")
  const connection = connectionName(ctx, reader, "http")
  const headers = reader.env("headers")
  const query = reader.object("query") ?? {}
  const secret = [checkSecrets(ctx, at(path, "headers"), headers), checkSecrets(ctx, at(path, "query"), query)].includes(true)
  // Without a connection nothing else fixes where a secret goes.
  if (secret && connection === undefined && !/^https?:\/\/[^/?#{}]+([/?#]|$)/i.test(url)) {
    problems.error(at(path, "url"), "with a secret and no connection, the scheme and host must be written out, not templated")
  }
  const node: HttpNode = {
    ...base, type, method, url: template("url", url),
    query: template("query", query, true), headers: template("headers", headers, true),
    output_as: reader.oneOf("output_as", ["json", "text", "file"] as const) ?? "json",
  }
  if (connection !== undefined) node.connection = connection
  const body = reader.get("body")
  if (body !== undefined) {
    if (method === "GET" || method === "HEAD") problems.error(at(path, "body"), `a ${method} request has no body`)
    node.body = template("body", body)
  }
  const files = reader.object("files")
  const whole = reader.string("body_file")
  if (files) {
    if (!Object.keys(files).length) problems.error(at(path, "files"), "names no file: give a map such as {file: \"{{ nodes.report.artifacts }}\"}")
    if (body !== undefined && !isObject(body)) problems.error(at(path, "body"), "goes with `files` as the other fields of the form, so it must be a map")
    node.files = template("files", files)
  }
  if (whole !== undefined) {
    if (body !== undefined || files) problems.error(at(path, "body_file"), "is the whole body: leave out `body` and `files`")
    node.body_file = template("body_file", whole)
  }
  if ((files || whole !== undefined) && (method === "GET" || method === "HEAD")) problems.error(at(path, files ? "files" : "body_file"), `a ${method} request has no body`)
  const ok = reader.get("ok_status")
  if (ok !== undefined) {
    if (Array.isArray(ok) && ok.length && ok.every((code) => Number.isInteger(code) && (code as number) >= 100 && (code as number) <= 599)) node.ok_status = ok as number[]
    else problems.error(at(path, "ok_status"), "must be a non-empty list of http status codes")
  }
  readPages(ctx, reader, node, item)
  return settle(node)
}
