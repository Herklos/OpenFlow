import { useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useViewport } from "../../../openboard/src/theme"
import type { FlowPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { EditScreen } from "../edit/index"
import type { Selection } from "../graph/contract.ts"
import { GraphView } from "../graph/graph-view"
import { focusStop, panelKeys } from "../graph/focus.ts"
import { flowsKey } from "../model/stream.ts"
import { useShell } from "../shell/context.ts"
import { Empty, Loading, LoadError, Problems } from "../ui/banner"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Segmented } from "../ui/segmented"
import { flowTabs } from "../views/model/screens.ts"
import { ScreenView } from "../views/screen-view"
import { TextLink } from "../ui/text"
import { FlowInspect, selectionTitle } from "./flow-inspect"
import { RunTable } from "./run-table"
import { YamlTab, type Draft } from "./yaml-tab"

/** A declared screen is `s:<id>`. */
type Tab = "graph" | "yaml" | "runs" | `s:${string}`

function FlowView({ name }: { name: string }) {
  const { width } = useViewport()
  const side = width >= 1024
  const router = useRouter()
  const shell = useShell()
  const flow = useFlow()
  const { edit, screen } = useLocalSearchParams<{ edit?: string; screen?: string }>()
  const found = useResource<FlowPayload>(flow.client, `/flows/${encodeURIComponent(name)}`, flowsKey(flow.live))
  const [tab, setTab] = useState<Tab>(screen ? `s:${screen}` : "graph")
  // A link to a screen of the flow that is already open.
  const [asked, setAsked] = useState(screen)
  if (asked !== screen) { setAsked(screen); if (screen) setTab(`s:${screen}`) }
  const [editing, setEditing] = useState(edit === "1")
  const [selected, setSelected] = useState<Selection>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const data = found.data
  const def = data?.flow.def
  const problems = data?.flow.problems ?? []
  const invalid = !def || problems.some((p) => p.severity === "error")
  const why = invalid ? "Fix the errors in this flow first." : flow.blocked
  const unsaved = Boolean(draft && draft.source !== draft.original)
  if (!data) return <div className="of-page"><div className="of-column">{found.error ? <><LoadError error={found.error} /><TextLink href="/">See all flows</TextLink></> : <Loading />}</div></div>
  if (editing) return <EditScreen name={name} flow={data.flow} source={data.source} onSaved={flow.refresh} onExit={() => { setEditing(false); router.setParams({ edit: undefined }) }} />
  const screens = flowTabs(name, def?.screens)
  const shown = tab.startsWith("s:") ? screens.find((s) => `s:${s.id}` === tab) : undefined
  const view: Tab = tab.startsWith("s:") && !shown ? "graph" : tab
  const own = selected ? problems.filter((p) => p.path.includes(selected.id)) : []
  const inspect = def && selected ? <FlowInspect def={def} selected={selected} problems={own} /> : null
  const heading = def && selected ? selectionTitle(def, selected) : ""
  return (
    <div className="of-screen">
      <div className="of-bar">
        <div className="name">
          <h1>{def?.title ?? name}</h1>
          {def?.description ? <div className="meta"><span>{def.description}</span></div> : null}
        </div>
        <div className="tools">
          <Segmented<Tab> label="View" value={view} onChange={setTab} options={[{ value: "graph", label: "Graph" }, ...screens.map((s) => ({ value: `s:${s.id}` as const, label: s.title })), { value: "yaml", label: unsaved ? "YAML, unsaved" : "YAML" }, { value: "runs", label: "Runs" }]} />
          <Button disabled={unsaved} title={unsaved ? "Save or discard the YAML changes first." : undefined} onPress={() => setEditing(true)}>Edit</Button>
          <Button kind="primary" disabled={Boolean(why)} title={why || undefined} onPress={() => shell.run(name)}>Run</Button>
        </div>
      </div>
      {view === "graph" ? (
        <>
          {problems.length ? <div className="of-problem-strip"><Problems problems={problems} /></div> : null}
          <div className="of-split">
            {def
              ? <GraphView def={def} selected={selected} onSelect={setSelected} />
              : <div className="of-page"><div className="of-column"><Empty title="No graph to show" body="This file has errors, so there is no graph yet. Fix them in the YAML view or in Edit." action={<Button onPress={() => setTab("yaml")}>Open the YAML</Button>} /></div></div>}
            {side && inspect ? (
              <aside className="of-inspector" aria-label={heading} onKeyDown={panelKeys(selected?.kind === "node" ? selected.id : "", () => setSelected(null))}>
                <div className="of-inspector-head">
                  <h2>{heading}</h2>
                  <Button kind="quiet" small onPress={() => { focusStop(selected?.kind === "node" ? selected.id : ""); setSelected(null) }}>Close</Button>
                </div>
                {inspect}
              </aside>
            ) : null}
          </div>
        </>
      ) : null}
      {shown ? <ScreenView key={shown.id} owner="flow" name={name} id={shown.id} /> : null}
      {view === "yaml" ? <YamlTab name={name} payload={data} draft={draft} setDraft={setDraft} /> : null}
      {view === "runs" ? (
        <div className="of-page">
          <div className="of-column wide">
            {data.runs.length ? <RunTable runs={data.runs} showFlow={false} /> : <Empty title="No runs yet" body="Press Run to start the first one." />}
          </div>
        </div>
      ) : null}
      {!side ? (
        <Dialog open={Boolean(inspect) && view === "graph"} onClose={() => setSelected(null)} title={heading} testID="definition">
          {inspect}
        </Dialog>
      ) : null}
    </div>
  )
}

export function FlowScreen() {
  const { name = "" } = useLocalSearchParams<{ name: string }>()
  if (!name) return <div className="of-page"><div className="of-column"><Empty title="No flow picked" action={<TextLink href="/">See all flows</TextLink>} /></div></div>
  return <FlowView key={name} name={name} />
}
