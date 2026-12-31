// What a pack brings, needs and writes, in words.
import { plural } from "../model/format.ts"
import type { PackNeed, PackPlanPayload, PackRow } from "../../../../src/flow/web/contract.ts"

/** "5 flows, 3 kinds of records and 1 domain" */
export function bringsText(pack: PackRow): string {
  const parts = [
    pack.flows.length ? plural(pack.flows.length, "flow") : "",
    pack.kinds.length ? plural(pack.kinds.length, "kind of records", "kinds of records") : "",
    pack.roles.length ? plural(pack.roles.length, "role") : "",
    pack.domains.length ? plural(pack.domains.length, "domain") : "",
  ].filter(Boolean)
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "Nothing that runs"
}

export const missing = (pack: PackRow): PackNeed[] => pack.needs.filter((need) => !need.ok)

/** Packs in the project first, then the others, by title. */
export const orderPacks = (packs: PackRow[]): PackRow[] =>
  [...packs].sort((a, b) => Number(!a.installed) - Number(!b.installed) || a.title.localeCompare(b.title))

export function findPacks(packs: PackRow[], text: string): PackRow[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return packs.filter((p) => {
    const all = [p.name, p.title, p.description, p.field, ...[...p.flows, ...p.kinds].flatMap((part) => [part.name, part.title])].join(" ").toLowerCase()
    return words.every((w) => all.includes(w))
  })
}

/** Files in the way: a pack never writes over what is there. */
export const inTheWay = (plan: PackPlanPayload): string[] => plan.files.filter((f) => f.state === "changed").map((f) => f.path)

export function filesText(plan: PackPlanPayload): string {
  const count = (state: PackPlanPayload["files"][number]["state"]) => plan.files.filter((f) => f.state === state).length
  const [fresh, same] = [count("new"), count("same")]
  return [fresh ? `${plural(fresh, "new file")}` : "", same ? `${same} already there` : ""].filter(Boolean).join(", ") || "No new files"
}

const GROUPS: [string, string[]][] = [
  ["Customers and sales", ["sales", "marketing", "support", "ecommerce", "community", "hospitality", "garage", "logistics", "passenger transport"]],
  ["Making and publishing", ["product", "content", "journalism", "research", "data", "automation", "software development", "translation", "production", "laboratory", "manufacturing quality", "agriculture"]],
  ["Running an organization", ["projects", "finance", "procurement", "legal", "people", "operations", "security", "property", "buildings", "energy producers", "construction", "insurance", "nonprofit", "association", "sport", "religious and cultural places", "health", "elder care", "veterinary", "public"]],
  ["Learning, events and home", ["education", "library", "museum", "events", "personal", "household"]],
]

/** What is in the project first, then the rest by kind of work. The order inside a group is the one given. */
export function groupPacks(packs: PackRow[], here: (pack: PackRow) => boolean): [string, PackRow[]][] {
  const rest = packs.filter((p) => !here(p))
  const known = GROUPS.flatMap(([, fields]) => fields)
  return ([
    ["In your project", packs.filter(here)],
    ...GROUPS.map(([title, fields]): [string, PackRow[]] => [title, rest.filter((p) => fields.includes(p.field))]),
    ["Other", rest.filter((p) => !known.includes(p.field))],
  ] as [string, PackRow[]][]).filter(([, list]) => list.length)
}
