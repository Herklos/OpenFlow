// Settings, Personal data: records past the time they are kept, and everything the project holds about someone.
import { useState } from "react"
import type { AboutPayload, KindsPayload, PrivacyPayload } from "../../../../src/flow/web/contract.ts"
import type { KindDef } from "../../../../src/flow/types.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useFlowTitles } from "../api/use-graphs.ts"
import { useResource } from "../api/use-resource.ts"
import { Section } from "../blocks/section"
import { dateText } from "../data/format.ts"
import { saveText } from "../data/save.ts"
import { plural } from "../model/format.ts"
import { recordsKey } from "../model/stream.ts"
import { fieldTitle, recordHref, statusTitle } from "../records/model/records.ts"
import { Disclosure } from "../settings/kit/disclosure"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Field, Input } from "../ui/field"
import { TextLink } from "../ui/text"
import { runHref } from "../views/model/screens.ts"
import { ForgetDialog } from "./forget-dialog"
import { nothingAbout, otherPlaces, whyDue } from "./model.ts"
import "../styles/privacy.css"

type Target = { id: string; title?: string; kind: string }
const FIRST = 20

function Due({ kinds, onForget }: { kinds: Map<string, KindDef>; onForget: (target: Target) => void }) {
  const flow = useFlow()
  const [all, setAll] = useState(false)
  const found = useResource<PrivacyPayload>(flow.client, "/privacy", recordsKey(flow.live))
  const due = found.data?.due
  const timed = [...kinds.values()].filter((k) => k.keep_for_days)
  return (
    <Section title="Past the time they are kept" count={due?.length || undefined}>
      {found.error ? <LoadError error={found.error} /> : null}
      {!due && !found.error ? <Loading /> : null}
      {due && !due.length ? <p className="of-note">{timed.length ? `Nothing is past its time. ${timed.map((k) => `${k.title ?? k.name}: ${plural(k.keep_for_days!, "day")}`).join(", ")}.` : <>No kind of record says how long it is kept. Set it on a kind, under <TextLink href="/records">Records</TextLink>.</>}</p> : null}
      {due?.length ? (
        <>
          <p className="of-note">Nothing is removed by itself. Look at each one and decide.</p>
          <ul className="of-list">
            {(all ? due : due.slice(0, FIRST)).map((r) => (
              <li key={r.id} className="of-setting-row">
                <div className="what"><TextLink href={recordHref(r.id)}>{r.title || r.id}</TextLink><span>{r.id}, past its time since {dateText(r.due, "date")}: {whyDue(r, kinds.get(r.kind))}</span></div>
                <Button small label={`Forget ${r.id}`} onPress={() => onForget(r)}>Forget</Button>
              </li>
            ))}
          </ul>
          {!all && due.length > FIRST ? <div className="of-actions"><Button small onPress={() => setAll(true)}>Show all {due.length}</Button></div> : null}
        </>
      ) : null}
    </Section>
  )
}

function Found({ found, kinds, onForget }: { found: AboutPayload; kinds: Map<string, KindDef>; onForget: (target: Target) => void }) {
  const titles = useFlowTitles()
  const places = otherPlaces(found)
  if (nothingAbout(found)) return <p className="of-note" role="status">Nothing here holds "{found.text}". Other ways to write it are not found: try an email address or a part of the name.</p>
  return (
    <div className="of-about">
      <div className="of-actions">
        <p role="status">{plural(found.records.length, "record")}, {plural(found.runs.length, "run")} and {plural(places.reduce((n, p) => n + p.paths.length, 0), "file")} hold "{found.text}".</p>
        <Button small onPress={() => saveText(`about ${found.text}`, "json", JSON.stringify(found, null, 2))}>Save for the person who asks</Button>
      </div>
      {found.records.length ? (
        <ul className="of-list" aria-label="Records">
          {found.records.map((r) => {
            const kind = kinds.get(r.kind)
            return (
              <li key={r.id} className="of-setting-row">
                <div className="what">
                  <TextLink href={recordHref(r.id)}>{r.title || r.id}</TextLink>
                  <span>{r.id}, {kind ? statusTitle(kind, r.status) : r.status}{r.history.length ? `, ${plural(r.history.length, "change")}` : ""}</span>
                  {r.personal.length ? <span>About the person: {r.personal.map((name) => (kind ? fieldTitle(kind, name) : name)).join(", ")}</span> : null}
                </div>
                <Button small label={`Forget ${r.id}`} onPress={() => onForget(r)}>Forget</Button>
              </li>
            )
          })}
        </ul>
      ) : null}
      {found.runs.length ? (
        <ul className="of-list" aria-label="Runs">
          {found.runs.map((run) => (
            <li key={run.id}>
              <Disclosure summary={<><b>{titles[run.flow] ?? run.flow}</b> <span className="of-note">{run.says.length ? `says it ${plural(run.says.length, "time")}` : ""}{run.says.length && run.files.length ? ", " : ""}{run.files.length ? `in ${plural(run.files.length, "file")}` : ""}</span></>} aside={<TextLink href={runHref(run.id)} label={`Open the run ${run.id}`}>Open the run</TextLink>}>
                <ul className="of-forget-files">{run.says.map((line, i) => <li key={i}>{line}</li>)}{run.files.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
              </Disclosure>
            </li>
          ))}
        </ul>
      ) : null}
      {places.map(({ title, paths }) => <Disclosure key={title} summary={`${title}, ${plural(paths.length, "file")}`}><ul className="of-forget-files">{paths.map((path) => <li key={path}><code>{path}</code></li>)}</ul></Disclosure>)}
    </div>
  )
}

export function PrivacySection() {
  const flow = useFlow()
  const kinds = useResource<KindsPayload>(flow.client, "/kinds", String(flow.live.flows)).data?.kinds ?? []
  const defs = new Map(kinds.flatMap((k) => (k.def ? [[k.name, k.def] as const] : [])))
  const [text, setText] = useState("")
  const [found, setFound] = useState<AboutPayload>()
  const [error, setError] = useState<ApiError>()
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState<Target>()
  // Asked with a button and kept out of the address: what is typed here is a person's name.
  const search = async (wanted: string) => {
    if (!wanted.trim()) return
    setBusy(true)
    setError(undefined)
    try { setFound(await flow.client.get<AboutPayload>(`/privacy/about?q=${encodeURIComponent(wanted.trim())}`)) } catch (problem) { setFound(undefined); setError(problem as ApiError) } finally { setBusy(false) }
  }
  return (
    <>
      <Due kinds={defs} onForget={setTarget} />
      <Section title="What is held about someone">
        <form className="of-about-ask" onSubmit={(e) => { e.preventDefault(); void search(text) }}>
          <Field label="Name, address or number" hint="Looks in records, in what runs read and wrote, and in the files of the project."><Input value={text} onChange={setText} /></Field>
          <Button busy={busy} disabled={!text.trim()} onPress={() => void search(text)}>Search</Button>
        </form>
        {error ? <LoadError error={error} /> : null}
        {found ? <Found found={found} kinds={defs} onForget={setTarget} /> : null}
      </Section>
      <ForgetDialog id={target?.id} title={target?.title} kind={target && defs.get(target.kind)} onClose={() => setTarget(undefined)} onDone={() => { setTarget(undefined); if (found) void search(found.text) }} />
    </>
  )
}
