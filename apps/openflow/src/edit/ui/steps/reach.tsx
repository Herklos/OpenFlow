// What an agent can look up and call while it works: knowledge sources, and tools of connections.
import { useState } from "react"
import type { ConnectionsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { useResource } from "../../../api/use-resource.ts"
import { Input, Select } from "../../../ui"
import { entryName, grants, toggled, withGrant } from "../../model/steps.ts"
import { CheckList, NumberSetting, type Bound } from "../controls"

export function KnowledgeSetting({ bound, sources }: { bound: Bound; sources: string[] }) {
  const value = bound.get(["knowledge"])
  const chosen = (Array.isArray(value) ? value : []).map((entry) => entryName(entry, "source"))
  if (!sources.length && !chosen.length) return null
  const change = (next: string[]) => {
    const name = [...next, ...chosen].find((n) => next.includes(n) !== chosen.includes(n))
    if (name) bound.set(["knowledge"], toggled(value, "source", name, next.includes(name)), "Change the knowledge")
  }
  return <CheckList label="Knows about" name="knowledge" options={sources} chosen={chosen} problems={bound.problems("knowledge")} empty="" onChange={change} />
}

const WRITES = [{ value: "refuse", label: "May only read" }, { value: "ask", label: "Asks before each change" }, { value: "allow", label: "May change things" }]

export function GrantsSetting({ bound }: { bound: Bound }) {
  const { client } = useFlow()
  const rows = useResource<ConnectionsPayload>(client, "/connections", "").data?.connections ?? []
  const value = bound.get(["connections"])
  const given = grants(value)
  const names = [...rows.map((c) => c.name), ...given.map((g) => g.name).filter((name) => !rows.some((c) => c.name === name))]
  if (!names.length) return null
  return (
    <>
    <fieldset className="of-ed-checks">
      <legend><span>Can use</span><code aria-hidden="true">connections</code></legend>
      {names.map((name) => {
        const grant = given.find((g) => g.name === name)
        const set = (change: Parameters<typeof withGrant>[2]) => bound.set(["connections"], withGrant(value, name, change), `Change what ${name} may be used for`)
        return (
          <div key={name} className="of-ed-grant">
            <label>
              <input type="checkbox" checked={Boolean(grant)} onChange={(e) => bound.set(["connections"], toggled(value, "name", name, e.target.checked), "Change the connections")} />
              <span>{rows.find((c) => c.name === name)?.title ?? name}</span>
            </label>
            {grant ? (
              <div className="more">
                <Select label={`What ${name} may be used for`} value={grant.write} options={WRITES} onChange={(write) => set({ write })} />
                <ToolNames key={name} name={name} tools={grant.tools} onChange={(tools) => set({ tools })} />
              </div>
            ) : null}
          </div>
        )
      })}
      {bound.problems("connections").map((p, i) => <p key={i} className="error" role="alert">{p.message}</p>)}
    </fieldset>
    {given.length ? <NumberSetting bound={bound} path={["max_tool_calls"]} label="Calls at most" placeholder="100" /> : null}
    </>
  )
}

function ToolNames({ name, tools, onChange }: { name: string; tools: string[]; onChange: (tools: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft !== null) onChange(draft.split(",").map((s) => s.trim()).filter(Boolean))
    setDraft(null)
  }
  return <div onBlur={commit}><Input mono label={`Tools of ${name}, separated by commas`} placeholder="All its tools, or names such as get_*" value={draft ?? tools.join(", ")} onChange={setDraft} onEnter={commit} /></div>
}
