// Which flows hand records to which: one writes a kind, the other starts from it. As far as the definitions tell.
import type { LoadedFlow, RecordNode, RecordTrigger } from "../types.ts"

export type Handing = { from: string; to: string; records: string[] }

const WRITES = new Set<RecordNode["action"]>(["create", "update", "note", "merge"])

/** False only when the step gives a status that no way to fit `when` allows. Anything it cannot tell may start the flow. */
function mayFit(node: RecordNode, when: string | undefined): boolean {
  const status = node.fields?.status
  if (when === undefined || typeof status !== "string" || status.includes("{{") || /!(?!=)|\?/.test(when)) return true
  return when.split("||").some((way) => {
    const asked = [...way.matchAll(/record\.status\s*==\s*(?:'([^']*)'|"([^"]*)")/g)].map((m) => m[1] ?? m[2])
    return asked.every((one) => one === status)
  })
}

function starts(node: RecordNode, trigger: RecordTrigger): boolean {
  if (node.kind !== trigger.kind || !WRITES.has(node.action)) return false
  return (trigger.on !== "created" || node.action === "create") && mayFit(node, trigger.when)
}

export function handings(flows: LoadedFlow[]): Handing[] {
  const found = new Map<string, Handing>()
  for (const to of flows) for (const trigger of to.def?.triggers ?? []) {
    if (trigger.type !== "record") continue
    for (const from of flows) {
      // With `changed`, what a flow writes does not start itself.
      if (trigger.on === "changed" && from.name === to.name) continue
      if (!(from.def?.nodes ?? []).some((node) => node.type === "record" && starts(node, trigger))) continue
      const key = `${from.name}>${to.name}`
      const one = found.get(key) ?? { from: from.name, to: to.name, records: [] }
      if (!one.records.includes(trigger.kind)) one.records.push(trigger.kind)
      found.set(key, one)
    }
  }
  return [...found.values()]
}
