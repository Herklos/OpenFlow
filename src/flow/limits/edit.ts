// Sets or removes a cap in the file that holds it, keeping comments and layout as the editor does.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { writeSafely } from "../disk/write.ts"
import { isMap, type YAMLMap } from "yaml"
import { edit, ensureMap, root as top } from "../../../apps/openflow/src/edit/model/doc.ts"
import { didYouMean } from "../def/check.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import { parseDomain } from "../def/domain/load.ts"
import type { OnOver } from "../types.ts"
import type { LevelKind } from "./levels.ts"
import { fileOf, hashOf } from "./table.ts"

export class LimitError extends Error {
  readonly code: "invalid" | "unknown" | "conflict"
  constructor(code: LimitError["code"], message: string) {
    super(message)
    this.code = code
  }
}

export type Change = { level: LevelKind; name: string; day_cost_usd: number | null; base?: string }

/** The map at `path`, or undefined. */
function mapAt(map: YAMLMap, path: string[]): YAMLMap | undefined {
  let at: unknown = map
  for (const key of path) at = isMap(at) ? at.get(key, true) : undefined
  return isMap(at) ? at : undefined
}

function changed(source: string, path: string[], key: string, value: number | string | null): string {
  return edit(source, (doc) => {
    if (value !== null) {
      let map = top(doc)
      for (const step of path) map = ensureMap(doc, map, step)
      map.set(map.has(key) ? key : doc.createNode(key), value)
      return
    }
    mapAt(top(doc), path)?.delete(key)
    // An empty `budget: {}` is an error of its own.
    for (let depth = path.length; depth > 0; depth--) {
      const map = mapAt(top(doc), path.slice(0, depth))
      if (!map || map.items.length) break
      mapAt(top(doc), path.slice(0, depth - 1))!.delete(path[depth - 1]!)
    }
  })
}

function checkName(root: string, level: LevelKind, name: string): void {
  if (level === "all") return
  if (level === "provider") {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new LimitError("invalid", `"${name}" is not a provider id, such as xai or anthropic`)
    return
  }
  const flows = loadFlows(root, loadConfig(root).config)
  const names = level === "flow" ? flows.map((f) => f.name) : loadDomains(root, flows).map((d) => d.name)
  if (!names.includes(name)) throw new LimitError("unknown", `there is no ${level} "${name}"${didYouMean(name, names)}`)
}

/** Errors the new text would have: a cap is not saved into a file that would then not load. */
function errors(root: string, level: LevelKind, name: string, source: string): string[] {
  if (level === "flow") {
    const flow = loadFlows(root, loadConfig(root).config, { name, source }).find((f) => f.name === name)!
    return flow.problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`)
  }
  if (level === "domain") {
    return parseDomain(source, name, loadFlows(root, loadConfig(root).config)).problems.filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`)
  }
  return []
}

/** What becomes of a call at work when a cap is passed, for the whole project. Returns the file written. */
export function setOnOver(root: string, value: OnOver, base?: string): string {
  return write(root, "all", "", "on_over", value, base)
}

/** From which part of a cap `limit_near` goes out. Returns the file written. */
export function setWarnAt(root: string, value: number, base?: string): string {
  if (!(Number.isFinite(value) && value >= 0 && value <= 1)) throw new LimitError("invalid", "the warning goes out at a part of the cap from 0 to 1, such as 0.8; 0 is never")
  return write(root, "all", "", "warn_at", value, base)
}

function checkAmount(value: number | null): void {
  if (value !== null && !(typeof value === "number" && Number.isFinite(value) && value > 0)) {
    throw new LimitError("invalid", "a cap is a number of dollars above zero; remove it to have none")
  }
}

/** The most a run and all the runs it sets off may cost together. Returns the file written. */
export function setChainLimit(root: string, value: number | null, base?: string): string {
  checkAmount(value)
  return write(root, "all", "", "chain_cost_usd", value, base)
}

/** Returns the file written. */
export function setLimit(root: string, { level, name, day_cost_usd: value, base }: Change): string {
  checkAmount(value)
  checkName(root, level, name)
  return write(root, level, name, level === "provider" ? name : "day_cost_usd", value, base)
}

function write(root: string, level: LevelKind, name: string, key: string, value: number | string | null, base?: string): string {
  const file = fileOf(level, name)
  const path = join(root, file)
  if (base !== undefined && base !== hashOf(path)) throw new LimitError("conflict", `${file} changed since you looked at it: load the limits again, then save`)
  let source = ""
  try { source = readFileSync(path, "utf8") } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e
  }
  const where = level === "all" ? ["limits"] : level === "provider" ? ["limits", "day_cost_by_provider"] : ["budget"]
  let next: string
  try { next = changed(source, where, key, value) } catch (e) {
    throw new LimitError("invalid", `${file}: ${(e as Error).message} Fix it first.`)
  }
  if (next === source) return file
  const before = errors(root, level, name, source)
  const added = errors(root, level, name, next).filter((e) => !before.includes(e))
  if (added.length) throw new LimitError("invalid", `${file} would not load: ${added.join("; ")}`)
  writeSafely(path, next)
  return file
}
