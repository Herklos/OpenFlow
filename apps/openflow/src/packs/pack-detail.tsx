// What a pack brings and needs, the files it would write, and adding it.
import { useState } from "react"
import { Link } from "expo-router"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { plainName } from "../data/format.ts"
import { CopyLine } from "../settings/kit/copy-line"
import { StateWord } from "../settings/kit/state-word"
import { Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { markdown } from "../ui/markdown.ts"
import { domainHref } from "../views/model/screens.ts"
import { filesText, inTheWay } from "./model.ts"
import type { PackPart, PackPlanPayload, PackRow } from "../../../../src/flow/web/contract.ts"

function Names({ title, items, href }: { title: string; items: PackPart[]; href?: (name: string) => string }) {
  if (!items.length) return null
  return (
    <div>
      <dt>{title}</dt>
      <dd>
        <ul>{items.map(({ name, title }) => <li key={name}>{href ? <Link href={href(name) as "/flow"} className="of-link">{title}</Link> : title}</li>)}</ul>
      </dd>
    </div>
  )
}

function Add({ pack, plan, onAdded }: { pack: PackRow; plan: PackPlanPayload; onAdded: () => void }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState("")
  const add = async () => {
    setBusy(true)
    setFailed("")
    try {
      await flow.client.post(`/packs/${encodeURIComponent(pack.name)}`, {})
      flow.say(`Added ${pack.title}.`)
      onAdded()
    } catch (problem) {
      const { message, next } = problem as ApiError
      setFailed(["The pack was not added.", message, next].filter(Boolean).join(" "))
    } finally {
      setBusy(false)
    }
  }
  const blocking = inTheWay(plan)
  if (blocking.length) {
    return (
      <div className="of-pack-stop">
        <p>Your project has its own version of {blocking.length === 1 ? "a file" : "files"} this pack would write, so it cannot be added. Rename or remove {blocking.length === 1 ? "it" : "them"} first.</p>
        <ul>{blocking.map((path) => <li key={path}><code>.flows/{path}</code></li>)}</ul>
      </div>
    )
  }
  return (
    <div className="of-actions">
      <Button kind="primary" busy={busy} disabled={Boolean(flow.locked)} title={flow.locked || undefined} onPress={() => void add()}>Add {pack.title}</Button>
      {failed ? <p className="of-rec-error" role="alert">{failed}</p> : null}
    </div>
  )
}

export function PackDetail({ pack, onAdded }: { pack: PackRow; onAdded: () => void }) {
  const { client, live } = useFlow()
  const added = Boolean(pack.installed)
  const found = useResource<PackPlanPayload>(client, added ? null : `/packs/${encodeURIComponent(pack.name)}/plan`, `${live.flows}`)
  const plan = found.data
  const notes = plan ? [...plan.triggers, ...plan.actions] : []
  const needs = [...new Map([...pack.needs, ...(plan?.also.flatMap((one) => one.needs) ?? [])].map((need) => [`${need.kind}:${need.name}`, need])).values()]
  return (
    <>
      <dl className="of-pack-parts">
        <Names title="Flows" items={pack.flows} href={added ? (name) => `/flow?name=${encodeURIComponent(name)}` : undefined} />
        <Names title="Records" items={pack.kinds} href={added ? (name) => `/records?kind=${encodeURIComponent(name)}` : undefined} />
        <Names title="Roles" items={pack.roles} />
        {needs.length ? (
          <div>
            <dt>Needs</dt>
            <dd><ul>{needs.map((need) => (
              <li key={`${need.kind}:${need.name}`} className="need"><StateWord mark={need.ok ? "succeeded" : "waiting"} word={need.ok ? `${plainName(need.kind)} ${need.name}` : `${plainName(need.kind)} ${need.name}, to set up`} /><span className="of-note">{need.note}</span></li>
            ))}</ul></dd>
          </div>
        ) : null}
        {notes.length ? <div><dt>Good to know</dt><dd><ul>{notes.map((risk) => <li key={risk} className="of-md">{markdown(risk)}</li>)}</ul></dd></div> : null}
      </dl>
      {added && pack.installed !== pack.version ? <div><p className="of-note">Version {pack.version} is there, and yours is {pack.installed}. An update keeps the files you changed.</p><CopyLine text={`openflow packs update ${pack.name}`} label="the update command" /></div> : null}
      {found.error ? <LoadError error={found.error} /> : null}
      {!added && !plan && !found.error ? <Loading lines={1} /> : null}
      {plan ? (
        <>
          <details className="of-pack-files">
            <summary>{filesText(plan)}</summary>
            <ul>{plan.files.map((file) => <li key={file.path}><code>.flows/{file.path}</code>{file.state === "new" ? null : <span className="of-note">{file.state === "same" ? "already there" : "yours differs"}</span>}</li>)}</ul>
          </details>
          {plan.also.length ? <p className="of-note">Also adds: {plan.also.map((one) => one.title).join(", ")}</p> : null}
          <Add pack={pack} plan={plan} onAdded={onAdded} />
        </>
      ) : null}
      {added && pack.domains.length ? <div className="of-actions">{pack.domains.map(({ name, title }) => <Link key={name} href={domainHref(name)} className="of-link">Open {title}</Link>)}</div> : null}
    </>
  )
}
