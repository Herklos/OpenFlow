// The files a run kept. Pictures are shown small and open large; everything else is downloaded.
import { useState } from "react"
import type { RunState } from "../../../../src/flow/types.ts"
import { PREVIEW_LIMIT, useDownload, usePicture } from "../api/use-file.ts"
import { itemNames } from "../data/items.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Text } from "../ui/text"
import { fileAddress, fileName, previewType, sizeText, typeText, type RunFile } from "./model/files.ts"
import "../styles/data.css"

function FileRow({ run, file, step, item }: { run: string; file: RunFile; step: boolean; item?: string }) {
  const [open, setOpen] = useState(false)
  const address = fileAddress(run, file.path)
  const { download, busy, error } = useDownload(address, fileName(file))
  const type = file.size <= PREVIEW_LIMIT ? previewType(file) : undefined
  const picture = usePicture(address, type)
  const name = fileName(file)
  const about = [item, sizeText(file.size), typeText(file), step ? `from ${file.node}` : ""].filter(Boolean).join(", ")
  return (
    <li>
      {picture ? (
        <button type="button" className="of-thumb" aria-label={`Open ${name}`} onClick={() => setOpen(true)}><img src={picture} alt="" /></button>
      ) : null}
      <span>
        {name}
        <span title={file.name}>{about}</span>
        {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      </span>
      <Button kind="quiet" small busy={busy} disabled={!address} label={`Download ${name}${item ? ` of ${item}` : ""}`} onPress={() => { void download() }}>Download</Button>
      {open && picture ? (
        <Dialog open title={item ? `${name}, ${item}` : name} onClose={() => setOpen(false)} wide>
          <img className="of-large" src={picture} alt={name} />
        </Dialog>
      ) : null}
    </li>
  )
}

/** `steps`: say which step each file came from, when they are listed together. */
export function RunFiles({ run, files, steps = false }: { run: RunState; files: RunFile[]; steps?: boolean }) {
  const names = Object.fromEntries(run.def.nodes.filter((n) => files.some((f) => f.node === n.id && f.index !== undefined)).map((n) => [n.id, itemNames(run, n)]))
  return (
    <section>
      <h3>Files</h3>
      <ul className="of-files">
        {files.map((file) => (
          <FileRow key={`${run.id}/${file.node}/${file.path}/${file.visit}/${file.index ?? ""}`} run={run.id} file={file} step={steps} item={file.index === undefined ? undefined : names[file.node]?.[file.index] || `Item ${file.index + 1}`} />
        ))}
      </ul>
    </section>
  )
}
