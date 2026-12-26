// What runs wrote, as pages: the list, and the picked one at a reading measure. The pick is `run` in the address.
import { useState, type KeyboardEvent } from "react"
import { dateText } from "../data/format.ts"
import { Link, useRouter } from "expo-router"
import type { DocumentRef, ScreenPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { Value } from "../data/value"
import { Empty, Loading } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { PrintButton } from "../blocks/sheet-tools"
import { Split, useSplitWide } from "../blocks/split"
import { Status } from "../ui/status"
import { runHref } from "./model/screens.ts"

type Documents = Extract<ScreenPayload, { type: "documents" }>

const dated = (at: string) => dateText(at, "date") ?? at

function Entry({ doc }: { doc: DocumentRef }) {
  return (
    <>
      <span className="title">{doc.title}</span>
      <span className="meta"><span>{dated(doc.at)}</span><Status status={doc.status} size={12} /></span>
      {doc.excerpt ? <span className="excerpt">{doc.excerpt}</span> : null}
    </>
  )
}

function Page({ doc }: { doc: NonNullable<Documents["open"]> }) {
  const { say } = useFlow()
  const copy = () => {
    const text = typeof doc.value === "string" ? doc.value : JSON.stringify(doc.value, null, 2)
    Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => say("Copied."), () => say("Could not copy. Select the text instead."))
  }
  return (
    <article className="of-doc">
      <header>
        <h2>{doc.title}</h2>
        <p className="meta">
          <span>{dated(doc.at)}</span>
          <Status status={doc.status} size={12} />
          <Link href={runHref(doc.run)} className="of-link">Open the run</Link>
        </p>
        <div className="of-actions"><Button small onPress={copy}>Copy text</Button><PrintButton small /></div>
      </header>
      <Value value={doc.value} look={doc.look} label={doc.title} />
    </article>
  )
}

/** `href` is set in a dashboard block: the list alone, each row opening the document on its own page. */
export function DocumentsView({ screen, wanted, stale, href }: { screen: Documents; wanted?: string; stale: boolean; href?: string }) {
  const router = useRouter()
  const wide = useSplitWide()
  const [search, setSearch] = useState("")
  if (!screen.documents.length) return <div className="of-view-scroll"><div className="of-column"><Empty title="No documents yet" body="What a run writes appears here once it is written." /></div></div>
  if (href) {
    return (
      <ul className="of-list of-docs">
        {screen.documents.map((doc) => <li key={doc.run}><Link href={`${href}&run=${encodeURIComponent(doc.run)}` as "/domain"} className="of-doc-row"><Entry doc={doc} /></Link></li>)}
      </ul>
    )
  }
  const needle = search.trim().toLowerCase()
  const found = needle ? screen.documents.filter((d) => d.title.toLowerCase().includes(needle)) : screen.documents
  // Side by side the newest is open already; on a narrow screen only a picked one is.
  const picked = wanted ?? (wide ? screen.open?.run : undefined)
  const open = screen.open && screen.open.run === picked ? screen.open : undefined
  const move = (e: KeyboardEvent<HTMLUListElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("button")]
    rows[rows.indexOf(document.activeElement as HTMLElement) + step]?.focus()
  }
  const list = (
    <div className="of-docs">
      <div className="search"><Input label="Search titles" placeholder="Search titles" value={search} onChange={setSearch} /></div>
      {found.length ? (
        <ul onKeyDown={move}>
          {found.map((doc) => (
            <li key={doc.run}>
              <button type="button" className="of-doc-row" aria-current={doc.run === picked ? "true" : undefined} onClick={() => router.setParams({ run: doc.run })}><Entry doc={doc} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="none" role="status">No title matches.</p>}
      {screen.total > screen.documents.length ? <p className="none">The newest {screen.documents.length} of {screen.total} are listed.</p> : null}
    </div>
  )
  const detail = !picked ? null : open ? <Page key={open.run} doc={open} /> : <div className="of-doc">{stale ? <Loading lines={6} /> : <Empty title="This document is not here any more" />}</div>
  return <Split label="Documents" list={list} detail={detail} onBack={() => router.setParams({ run: undefined })} />
}
