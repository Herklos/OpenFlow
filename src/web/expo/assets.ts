import { readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export type ExpoAsset = { type: string; encoding: "utf8" | "base64"; body: string }
export type ExpoCsp = { scriptHashes: string[]; styleHashes: string[] }
export type ExpoBundle = { inputHash: string; csp: ExpoCsp; assets: Record<string, ExpoAsset> }

const cache = new Map<string, { mtime: number; bundle: ExpoBundle }>()

const read = (path: string): ExpoBundle | null => {
  let mtime = 0
  try { mtime = statSync(path).mtimeMs } catch { return null }
  const hit = cache.get(path)
  if (hit?.mtime === mtime) return hit.bundle
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as ExpoBundle
    if (!parsed?.assets || !parsed.csp) return null
    cache.set(path, { mtime, bundle: parsed })
    return parsed
  } catch {
    return null
  }
}

export function loadExpoBundle(dir = dirname(fileURLToPath(import.meta.url)), name = "expo-app.json"): ExpoBundle | null {
  for (const path of [join(dir, name), join(dir, "../../../dist", name)]) {
    const bundle = read(path)
    if (bundle) return bundle
  }
  return null
}
