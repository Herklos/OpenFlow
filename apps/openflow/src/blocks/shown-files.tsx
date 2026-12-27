// The photos, scans and letters a question is about, beside the answer (docs/UI.md).
import { useState } from "react"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { PREVIEW_LIMIT, useDownload, usePicture, useTextFile } from "../api/use-file.ts"
import { Fold } from "../data/fold"
import { previewType, sizeText, typeText } from "../screens/model/files.ts"
import { plural } from "../model/format.ts"
import { shownAddress, shownAs, type Shown } from "../screens/model/shown.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Text } from "../ui/text"
import "../styles/runs/shown.css"

function File({ file, address, only }: { file: Shown; address: string; only: boolean }) {
  const how = shownAs(file)
  const type = file.type ?? "application/octet-stream"
  const small = (file.size ?? 0) <= PREVIEW_LIMIT
  const picture = usePicture(how === "picture" && small ? address : undefined, previewType({ type }))
  const text = useTextFile(how === "text" ? address : undefined)
  const { download, open: openPdf, busy, error } = useDownload(address, file.name)
  const [large, setLarge] = useState(false)
  if (how === "missing") return <li className="gone"><span className="name">{file.name}</span><Text size={13} weight={600}>{file.why ? `This file can not be shown: ${file.why}` : "This file was not there when the question was asked."}</Text></li>
  return (
    <li className={how === "picture" && !only ? "one" : undefined}>
      {picture ? <button type="button" className="picture" aria-label={`Open ${file.name}`} onClick={() => setLarge(true)}><img src={picture} alt={file.name} /></button> : null}
      {text ? <Fold height={220}><pre className="of-code" aria-label={file.name}>{text}</pre></Fold> : null}
      <div className="about">
        <span className="name" title={file.path}>{file.name}</span>
        <span className="facts">{[typeText({ type }), file.size === undefined ? "" : sizeText(file.size)].filter(Boolean).join(", ")}</span>
        {how === "pdf" ? <Button small busy={busy} label={`Open ${file.name}`} onPress={() => { void openPdf() }}>Open</Button> : null}
        <Button small kind="quiet" busy={busy && how !== "pdf"} label={`Download ${file.name}`} onPress={() => { void download() }}>Download</Button>
      </div>
      {file.changed ? <Text size={13} weight={600}>This file changed after the question was asked. You see it as it is now.</Text> : null}
      {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      {large && picture ? <Dialog open title={file.name} onClose={() => setLarge(false)} wide><img className="of-large" src={picture} alt={file.name} /></Dialog> : null}
    </li>
  )
}

export function ShownFiles({ need }: { need: NeedItem }) {
  const files = need.request.shown ?? []
  if (!files.length) return null
  const more = need.request.shown_more
  return (
    <>
      <ul className="of-shown" aria-label="Files this question is about">
        {files.map((file, n) => <File key={`${n}/${file.path}/${file.sha256 ?? ""}`} file={file} address={shownAddress(need, n)} only={files.length === 1} />)}
      </ul>
      {more ? <Text size={13} tone="ink2">{plural(more, "more file")} of this question {more === 1 ? "is" : "are"} not listed.</Text> : null}
    </>
  )
}
