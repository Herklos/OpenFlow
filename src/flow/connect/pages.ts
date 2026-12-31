// `pages:` of an http node: its keys, and the next address that a `Link` header names.
import { at, knownKeys, Reader } from "../def/check.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkExpression } from "../def/refs.ts"
import type { HttpNode } from "../types.ts"

/** What `items` reads of an answer; what comes after it also reads the list of the page and `link`. */
const OF_ANSWER = ["status", "headers", "body", "page"]
export const MAX_PAGES = 1000

export function readPages(ctx: NodeContext, reader: Reader, node: HttpNode, item: boolean): void {
  const raw = reader.object("pages")
  if (!raw) return
  const { problems } = ctx
  const path = at(reader.path, "pages")
  knownKeys(problems, path, raw, ["items", "next", "query", "max"])
  if (node.method !== "GET") problems.error(path, "reads a list with GET: leave `method` out")
  if (node.output_as !== "json") problems.error(path, "goes with `output_as: json`")
  const inner = new Reader(problems, path, raw)
  const expression = (where: string, text: string, local: string[]) => checkExpression(ctx, where, text, { item, local })
  const items = inner.string("items")
  if (items !== undefined) expression(at(path, "items"), items, OF_ANSWER)
  else if (inner.get("items") === undefined) problems.error(at(path, "items"), "is required: the list of a page, such as body.items")
  if ((inner.get("next") === undefined) === (inner.get("query") === undefined)) problems.error(path, "needs exactly one of `next` and `query`")
  const after = [...OF_ANSWER, "items"]
  const next = inner.string("next")
  if (next !== undefined) expression(at(path, "next"), next, [...after, "link"])
  const query = inner.object("query")
  if (query && !Object.keys(query).length) problems.error(at(path, "query"), "names nothing that changes from page to page")
  for (const [name, text] of Object.entries(query ?? {})) {
    if (typeof text === "string") expression(at(at(path, "query"), name), text, after)
    else problems.error(at(at(path, "query"), name), 'must be an expression, written as text such as "page + 1"')
  }
  const max = inner.int("max", 1) ?? 100
  if (max > MAX_PAGES) problems.error(at(path, "max"), `is at most ${MAX_PAGES}`)
  node.pages = { items: items ?? "", max, ...(next === undefined ? {} : { next }), ...(query ? { query: query as Record<string, string> } : {}) }
}

const LINK = /<([^<>]*)>((?:\s*;\s*[^;,=\s]+(?:\s*=\s*(?:"[^"]*"|[^;,\s]*))?)*)/g

/** The address a `Link` header gives for `rel="next"`, or null. */
export function linkNext(header: string | undefined): string | null {
  for (const [, url, params] of (header ?? "").matchAll(LINK)) {
    const rel = /;\s*rel\s*=\s*(?:"([^"]*)"|([^;,\s]+))/i.exec(params!)
    if ((rel?.[1] ?? rel?.[2])?.toLowerCase().split(/\s+/).includes("next")) return url!
  }
  return null
}
