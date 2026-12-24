// The last catalog read, kept in .flows/state so prices are known without asking opencode again.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { FlowsConfig } from "../types.ts"
import { opencodeOf, readCatalog, type ReadOptions } from "./read.ts"
import type { Catalog } from "./types.ts"

const file = (root: string) => join(root, ".flows", "state", "catalog.json")
const held = new Map<string, { sig: string; value?: Catalog }>()

export function cachedCatalog(root: string): Catalog | undefined {
  const path = file(root)
  let sig: string
  try { const s = statSync(path); sig = `${s.mtimeMs}:${s.size}` } catch { return }
  const hit = held.get(path)
  if (hit?.sig === sig) return hit.value
  let value: Catalog | undefined
  try { value = JSON.parse(readFileSync(path, "utf8")) as Catalog } catch { /* rewritten on the next read */ }
  if (!Array.isArray(value?.models) || !Array.isArray(value?.providers)) value = undefined
  held.set(path, { sig, value })
  return value
}

export function saveCatalog(root: string, catalog: Catalog): void {
  const path = file(root)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.${process.pid}.tmp`, JSON.stringify(catalog))
  renameSync(`${path}.${process.pid}.tmp`, path)
}

/** The cache when it is from this opencode and younger than `maxAgeMs`, else a fresh read. */
export async function catalogOf(root: string, config: FlowsConfig, options: ReadOptions & { maxAgeMs?: number } = {}): Promise<Catalog | undefined> {
  const own = opencodeOf(config, options.env ?? process.env)
  const cached = cachedCatalog(root)
  if (cached && cached.bin === (own.url ?? own.bin) && Date.now() - Date.parse(cached.at) < (options.maxAgeMs ?? 0)) return cached
  const found = await readCatalog(root, config, options)
  if (found) saveCatalog(root, found)
  return found
}
