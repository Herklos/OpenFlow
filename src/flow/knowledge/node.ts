// `knowledge:` of an agent node and the `search` node, checked when the flow is loaded.
import { existsSync } from "node:fs"
import { join } from "node:path"
import { at, didYouMean, knownKeys, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import { loadKinds } from "../records/kinds.ts"
import { whereProblem } from "../records/query.ts"
import type { Json, KnowledgeUse, NodeBase, SearchNode } from "../types.ts"

export const SEARCH_KEYS = ["in", "query", "limit", "max_chars"]

function checkSource(ctx: NodeContext, path: string, name: string) {
  const all = ctx.config.knowledge ?? {}
  if (!Object.hasOwn(all, name)) {
    const names = Object.keys(all)
    return ctx.problems.error(path, names.length ? `no knowledge source "${name}"${didYouMean(name, names)}: the sources are ${names.join(", ")}` : `no knowledge source "${name}": add it under \`knowledge:\` in .flows/config.yaml or as .flows/knowledge/${name}.yaml`)
  }
  const source = all[name]!
  if ("kind" in source) {
    const def = loadKinds(ctx.root).find((k) => k.name === source.kind)?.def
    if (!def) return ctx.problems.error(path, `source "${name}" reads the kind "${source.kind}", which is not in .flows/kinds/ or does not load`)
    const unknown = source.fields?.find((field) => field !== "body" && !Object.hasOwn(def.fields, field))
    if (unknown) ctx.problems.error(path, `source "${name}" reads the field "${unknown}", which the kind "${source.kind}" does not have`)
    const wrong = source.where === undefined ? undefined : whereProblem(source.where, [def])
    if (wrong) ctx.problems.error(path, `source "${name}", where: ${wrong}`)
  }
  if ("runs" in source && !["yaml", "yml"].some((ext) => existsSync(join(ctx.root, ".flows", "flows", `${source.runs}.${ext}`)))) {
    ctx.problems.warn(path, `source "${name}" reads the runs of "${source.runs}", and there is no such flow`)
  }
}

export function knowledgeUses(ctx: NodeContext, path: string, raw: Json | undefined, item: boolean): KnowledgeUse[] | undefined {
  if (raw === undefined) return
  const list = Array.isArray(raw) ? raw : [raw]
  return list.flatMap((entry, i): KnowledgeUse[] => {
    const where = at(path, i)
    if (typeof entry === "string") {
      checkSource(ctx, where, entry)
      return [{ source: entry }]
    }
    if (!isObject(entry) || typeof entry.source !== "string") {
      ctx.problems.error(where, "is the name of a source, or a map with `source` and `query`, `limit`, `max_chars`")
      return []
    }
    knownKeys(ctx.problems, where, entry, ["source", "query", "limit", "max_chars"])
    checkSource(ctx, at(where, "source"), entry.source)
    const reader = new Reader(ctx.problems, where, entry)
    const use: KnowledgeUse = { source: entry.source }
    const query = reader.string("query")
    if (query !== undefined) {
      checkTemplate(ctx, at(where, "query"), query, { item })
      use.query = query
    }
    for (const key of ["limit", "max_chars"] as const) {
      const value = reader.int(key, 1)
      if (value !== undefined) use[key] = value
    }
    return [use]
  })
}

export function parseSearchNode(ctx: NodeContext, reader: Reader, base: NodeBase, item: boolean): SearchNode {
  const { path, problems } = reader
  const given = reader.get("in")
  const names = typeof given === "string" ? [given] : reader.strings("in") ?? []
  if (given === undefined || (Array.isArray(given) && !given.length)) problems.error(at(path, "in"), "is required: a source of `knowledge:` in the config, or a list of them")
  for (const name of names) checkSource(ctx, at(path, "in"), name)
  const query = reader.string("query")
  if (query === undefined && reader.get("query") === undefined) problems.error(at(path, "query"), "is required")
  else if (query !== undefined) checkTemplate(ctx, at(path, "query"), query, { item })
  const node: SearchNode = { ...base, type: "search", in: names, query: query ?? "" }
  for (const key of ["limit", "max_chars"] as const) {
    const value = reader.int(key, 1)
    if (value !== undefined) node[key] = value
  }
  return node
}
