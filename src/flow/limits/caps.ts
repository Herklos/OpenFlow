// The daily caps as the files on disk have them now, never as a run pinned them.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { loadConfig } from "../def/index.ts"
import type { FlowsConfig } from "../types.ts"

export type Caps = {
  day?: number
  providers: Record<string, number>
  domains: { name: string; flows: string[]; cap?: number }[]
  flows: Record<string, number>
  unpriced: "ask" | "allow"
}

type Doc = { flows?: unknown; budget?: { day_cost_usd?: unknown } }

/** The last readable version of each file: a half-written or broken file must not lift its cap. */
const held = new Map<string, { sig: string; doc: Doc }>()

function read(path: string): Doc | undefined {
  const last = held.get(path)
  try {
    const stat = statSync(path)
    const sig = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`
    if (last?.sig === sig) return last.doc
    const doc = parse(readFileSync(path, "utf8")) as Doc | null
    if (!doc || typeof doc !== "object") return last?.doc
    held.set(path, { sig, doc })
    return doc
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return
    return last?.doc
  }
}

function files(root: string, dir: string): [string, Doc][] {
  let names: string[]
  try { names = readdirSync(join(root, ".flows", dir)).filter((n) => n.endsWith(".yaml")).sort() } catch { return [] }
  return names.flatMap((file): [string, Doc][] => {
    const doc = read(join(root, ".flows", dir, file))
    return doc ? [[file.slice(0, -".yaml".length), doc]] : []
  })
}

const money = (value: unknown): number | undefined => (typeof value === "number" && value > 0 ? value : undefined)

/** `fallback`: the last good config of a host, used while config.yaml has errors. */
export function readCaps(root: string, fallback?: FlowsConfig): Caps {
  const { config, problems } = loadConfig(root)
  const limits = problems.some((p) => p.severity === "error") && fallback ? fallback.limits : config.limits
  const flows: Record<string, number> = {}
  for (const [name, doc] of files(root, "flows")) {
    const cap = money(doc.budget?.day_cost_usd)
    if (cap !== undefined) flows[name] = cap
  }
  return {
    day: limits?.day_cost_usd,
    providers: limits?.day_cost_by_provider ?? {},
    domains: files(root, "domains").map(([name, doc]) => ({ name, flows: Array.isArray(doc.flows) ? doc.flows.map(String) : [], cap: money(doc.budget?.day_cost_usd) })),
    flows,
    unpriced: limits?.unpriced ?? "ask",
  }
}

export const anyCap = (caps: Caps): boolean =>
  caps.day !== undefined || !!Object.keys(caps.providers).length || !!Object.keys(caps.flows).length || caps.domains.some((d) => d.cap !== undefined)
