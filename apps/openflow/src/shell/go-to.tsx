import { useEffect, useState } from "react"
import { useRouter } from "expo-router"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import type { DomainsPayload, FlowsPayload, RunsPayload } from "../../../../src/flow/web/contract.ts"
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { findEntries, type Entry } from "../model/goto.ts"
import { dayLabel, clock, sortByTitle } from "../model/groups.ts"
import { statusLook } from "../model/status.ts"
import { Dialog } from "../ui/dialog"
import { domainHref } from "../views/model/screens.ts"
import { useShell } from "./context.ts"

function Finder({ onClose }: { onClose: () => void }) {
  const flow = useFlow()
  const router = useRouter()
  const shell = useShell()
  const { scheme, setPreference } = useTheme()
  const { isPhone } = useViewport()
  const flows = useResource<FlowsPayload>(flow.client, "/flows", "")
  const runs = useResource<RunsPayload>(flow.client, "/runs?limit=40", "")
  const domains = useResource<DomainsPayload>(flow.client, "/domains", "")
  const kinds = useResource<KindsPayload>(flow.client, "/kinds", "").data?.kinds ?? []
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const actions = new Map<string, () => void>()
  const entries: Entry[] = []
  const add = (entry: Entry, run: () => void) => { entries.push(entry); actions.set(entry.id, run) }
  add({ id: "create", group: "Actions", label: "Create a flow" }, shell.create)
  add({ id: "packs", group: "Actions", label: "Browse packs", detail: "Ready-made flows for a field of work" }, () => router.push("/packs"))
  add({ id: "create-domain", group: "Actions", label: "Create a domain" }, shell.createDomain)
  if (query) for (const [id, label] of [["spending", "Settings: spending caps"], ["providers", "Settings: providers"], ["roles", "Settings: roles"], ["evals", "Settings: evaluations"], ["knowledge", "Settings: knowledge sources"], ["rules", "Settings: rules"], ["notices", "Settings: quiet hours and digest"], ["calendar", "Settings: working days and calendar address"], ["privacy", "Settings: personal data"], ["connections", "Settings: connections"]] as const) add({ id: `settings-${id}`, group: "Actions", label }, () => router.push(`/settings?section=${id}`))
  for (const kind of kinds) add({ id: `kind-${kind.name}`, group: "Records", label: kind.def?.title ?? kind.name }, () => router.push(`/records?kind=${encodeURIComponent(kind.name)}`))
  add({ id: "theme", group: "Actions", label: `Switch to ${scheme === "dark" ? "light" : "dark"} theme` }, () => setPreference(scheme === "dark" ? "light" : "dark"))
  add({ id: "overview", group: "Actions", label: "Open Overview" }, () => router.push("/"))
  add({ id: "all-runs", group: "Actions", label: "Open Runs" }, () => router.push("/runs"))
  for (const domain of sortByTitle(domains.data?.domains ?? [])) {
    const title = domain.title ?? domain.name
    add({ id: `domain:${domain.name}`, group: "Domains", label: title, detail: domain.name }, () => router.push(domainHref(domain.name)))
    // Editing and the screens are offered once something is typed.
    if (query) add({ id: `edit:${domain.name}`, group: "Actions", label: `Edit ${title}`, detail: domain.name }, () => router.push(`${domainHref(domain.name)}&edit=1`))
    if (query) for (const screen of domain.screens) add({ id: `screen:${domain.name}:${screen.id}`, group: "Domains", label: `${title}: ${screen.title}`, detail: domain.name }, () => router.push(domainHref(domain.name, screen.id)))
  }
  for (const item of sortByTitle(flows.data?.flows ?? [])) {
    add({ id: `flow:${item.name}`, group: "Flows", label: item.title ?? item.name, detail: item.name }, () => router.push(`/flow?name=${encodeURIComponent(item.name)}`))
    // Offered once something is typed, so the empty list stays short.
    if (item.valid && query) add({ id: `run-flow:${item.name}`, group: "Actions", label: `Run ${item.title ?? item.name}`, detail: item.name }, () => shell.run(item.name))
  }
  for (const run of runs.data?.runs ?? []) {
    const title = run.title ?? flows.data?.flows.find((f) => f.name === run.flow)?.title ?? run.flow
    const file = title === run.flow ? "" : `${run.flow}, `
    add({ id: `run:${run.id}`, group: "Runs", label: title, detail: `${file}${statusLook(run.status).label}, ${dayLabel(run.created_at, Date.now())} ${clock(run.created_at)}, ${run.id}` }, () => router.push(`/run?id=${encodeURIComponent(run.id)}`))
  }
  const found = findEntries(entries, query, 14)
  const active = Math.min(at, Math.max(0, found.length - 1))
  const choose = (entry: Entry | undefined) => {
    if (!entry) return
    onClose()
    // After the dialog has handed focus back, so the next one can take it.
    setTimeout(() => actions.get(entry.id)?.(), 0)
  }
  useEffect(() => { document.getElementById(`goto-${active}`)?.scrollIntoView({ block: "nearest" }) }, [active])
  return (
    <div className="of-goto">
      <input
        className="of-input"
        role="combobox"
        aria-expanded="true"
        aria-controls="goto-list"
        aria-activedescendant={found.length ? `goto-${active}` : undefined}
        aria-label="Go to a flow, a run or an action"
        placeholder={domains.data?.domains.length ? "Flow, domain, run or action" : "Flow, run or action"}
        value={query}
        autoFocus={!isPhone}
        onChange={(e) => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            setAt((active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % Math.max(1, found.length))
          } else if (e.key === "Enter") { e.preventDefault(); choose(found[active]) }
        }}
      />
      <ul id="goto-list" role="listbox" aria-label="Results">
        {found.map((entry, i) => (
          <li key={entry.id} id={`goto-${i}`} role="option" aria-selected={i === active} className={found[i - 1]?.group === entry.group ? undefined : "first"} onPointerMove={() => setAt(i)} onClick={() => choose(entry)}>
            <span className="label">{entry.label}</span>
            <span className="detail">{entry.detail ?? ""}</span>
            <span className="group">{found[i - 1]?.group === entry.group ? "" : entry.group}</span>
          </li>
        ))}
      </ul>
      {!found.length ? <p className="of-goto-none" role="status">Nothing matches. Try part of a flow name.</p> : null}
    </div>
  )
}

export function GoTo({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Go to" testID="go-to" wide>
      <Finder onClose={onClose} />
    </Dialog>
  )
}
