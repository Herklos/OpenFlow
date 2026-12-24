// Every role with the flows that use it: for `openflow roles` and the web page.
import { loadConfig, loadFlows } from "../def/index.ts"
import type { FlowsConfig, LoadedFlow, Problem } from "../types.ts"
import { loadRole, roleNames, type Role } from "./load.ts"

export type RoleRow = { name: string; title: string; model?: string; skills: string[]; connections: string[]; used_by: { flow: string; node: string }[]; problems: Problem[] }

/** A judge of proposals uses a role too. A flow with errors has no definition and counts for none. */
function users(flows: LoadedFlow[], name: string): RoleRow["used_by"] {
  return flows.flatMap((flow) => (flow.def?.nodes ?? []).flatMap((node) => {
    if (node.type !== "agent" && node.type !== "chat") return []
    const uses = node.role === name || (node.type === "agent" && node.proposals?.judge?.role === name)
    return uses ? [{ flow: flow.name, node: node.id }] : []
  }))
}

const rowOf = (flows: LoadedFlow[], role: Role): RoleRow => ({
  name: role.name,
  title: role.title ?? role.name,
  ...(typeof role.settings.model === "string" ? { model: role.settings.model } : {}),
  skills: (role.settings.skills ?? []) as string[],
  connections: ((role.settings.connections ?? []) as (string | { name: string })[]).map((c) => (typeof c === "string" ? c : c.name)),
  used_by: users(flows, role.name),
  problems: role.problems,
})

export function roleRows(root: string, config: FlowsConfig = loadConfig(root).config, flows = loadFlows(root, config)): { row: RoleRow; role: Role }[] {
  return roleNames(root).map((name) => {
    const role = loadRole(root, config, name)
    return { row: rowOf(flows, role), role }
  })
}
