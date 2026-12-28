// Who the agents are: each role, what it may reach, and the steps that take it.
import type { RoleRow, RolesPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useFlowTitles } from "../api/use-graphs.ts"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { Empty, Loading, LoadError, Problems } from "../ui/banner"
import { Independence } from "./project/independence"
import { CopyLine } from "./kit/copy-line"
import { Disclosure } from "./kit/disclosure"
import { FlowLinks } from "./kit/flow-links"
import { StateWord } from "./kit/state-word"

const EXAMPLE = `---
title: Editor
model: writer
access: read
---
Cut what is not needed. Keep the author's words.
`

function Row({ role, titles }: { role: RoleRow; titles: Record<string, string | undefined> }) {
  const flows = [...new Set(role.used_by.map((use) => use.flow))].map((flow) => ({ flow, title: titles[flow] }))
  const reach = [role.skills.length ? `Skills: ${role.skills.join(", ")}` : "", role.connections.length ? `Can use: ${role.connections.join(", ")}` : ""].filter(Boolean)
  return (
    <Disclosure
      summary={
        <>
          <span className="title">{role.title}</span>
          {role.problems.length ? <StateWord mark="failed" word="Has a problem" /> : null}
          <span className="sub">{role.model ? `Works with ${role.model}` : "Works with the model of the step"}</span>
        </>
      }
      aside={<FlowLinks flows={flows} />}
    >
      <Problems problems={role.problems} />
      <p className="of-settings-note">Named {role.name} in your flows. Its instructions are in .flows/roles/{role.name}.md.</p>
      {reach.map((line) => <p key={line}>{line}</p>)}
      {role.used_by.length ? <p>Steps: {role.used_by.map((use) => `${use.node} in ${titles[use.flow] ?? use.flow}`).join(", ")}</p> : null}
    </Disclosure>
  )
}

export function RolesSection() {
  const flow = useFlow()
  const titles = useFlowTitles()
  const found = useResource<RolesPayload>(flow.client, "/roles", flowsKey(flow.live))
  if (!found.data) return found.error ? <LoadError error={found.error} /> : <Loading />
  const roles = [...found.data.roles].sort((a, b) => a.title.localeCompare(b.title))
  if (!roles.length) {
    return (
      <>
        <Empty title="No roles yet" body="A role says once who an agent is, for every step that needs one. To add one, save a file like this as .flows/roles/editor.md, then choose it in a step." />
        <CopyLine block text={EXAMPLE} label="the example role" />
        <Independence />
      </>
    )
  }
  return (
    <>
      <div className="of-settings-intro"><p>Who your agents are. A step takes a role and adds what is special to it.</p></div>
      <ul className="of-list">{roles.map((role) => <li key={role.name}><Row role={role} titles={titles} /></li>)}</ul>
      <Independence />
    </>
  )
}
