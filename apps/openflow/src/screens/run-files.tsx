// The files a run kept. Pictures are shown small and open large; everything else is downloaded.
import { useEffect, useState } from "react"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Text } from "../ui/text"
import { fileAddress, previewType, sizeText, type RunFile } from "./model/files.ts"
import "../styles/data.css"

/** A larger picture is not fetched just to draw a small one. */
const PREVIEW_LIMIT = 5_000_000

/** The bytes under a type the page chose, never the one that would let a browser run them. */
function usePicture(address: string | undefined, type: string | undefined, size: number): string {
  const { client } = useFlow()
  const [url, setUrl] = useState("")
  useEffect(() => {
    if (!address || !type) return
    const stop = new AbortController()
    let made = ""
    client.blob(address, stop.signal).then(
      (blob) => {
        if (stop.signal.aborted) return
        made = URL.createObjectURL(new Blob([blob], { type }))
        setUrl(made)
      },
      () => { /* the download still says what is wrong */ },
    )
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made); setUrl("") }
  }, [client, address, type, size])
  return url
}

function FileRow({ run, file, step }: { run: string; file: RunFile; step: boolean }) {
  const { client } = useFlow()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const address = fileAddress(run, file.path)
  const type = file.size <= PREVIEW_LIMIT ? previewType(file) : undefined
  const picture = usePicture(address, type, file.size)
  const download = async () => {
    if (!address) return
    setBusy(true)
    setError("")
    try {
      const url = URL.createObjectURL(new Blob([await client.blob(address)], { type: "application/octet-stream" }))
      const link = document.createElement("a")
      link.href = url
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      setError(`${(e as ApiError).message} Try Download again.`)
    }
    setBusy(false)
  }
  const about = [sizeText(file.size), file.type, step ? `from ${file.node}` : "", file.index === undefined ? "" : `item ${file.index + 1}`].filter(Boolean).join(", ")
  return (
    <li>
      {picture ? (
        <button type="button" className="of-thumb" aria-label={`Open ${file.name}`} onClick={() => setOpen(true)}><img src={picture} alt="" /></button>
      ) : null}
      <span>
        {file.name}
        <span>{about}</span>
        {error ? <Text size={13} tone="failed" alert>{error}</Text> : null}
      </span>
      <Button kind="quiet" small busy={busy} disabled={!address} label={`Download ${file.name}`} onPress={() => { void download() }}>Download</Button>
      {open && picture ? (
        <Dialog open title={file.name} onClose={() => setOpen(false)} wide>
          <img className="of-large" src={picture} alt={file.name} />
        </Dialog>
      ) : null}
    </li>
  )
}

/** `steps`: say which step each file came from, when they are listed together. */
export function RunFiles({ run, files, steps = false }: { run: string; files: RunFile[]; steps?: boolean }) {
  return (
    <section>
      <h3>Files</h3>
      <ul className="of-files">
        {files.map((file) => <FileRow key={`${run}/${file.node}/${file.path}/${file.visit}/${file.index ?? ""}`} run={run} file={file} step={steps} />)}
      </ul>
    </section>
  )
}
