// Files that agents wrote or a person gave, fetched with the key of the page.
import { useEffect, useState } from "react"
import type { ApiError } from "./client.ts"
import { useFlow } from "./live.tsx"

/** A larger picture is not fetched just to draw a small one. */
export const PREVIEW_LIMIT = 5_000_000

/** The bytes under a type the page chose, never the one that would let a browser run them. */
export function usePicture(address: string | undefined, type: string | undefined): string {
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
  }, [client, address, type])
  return url
}

export function useDownload(address: string | undefined, name: string) {
  const { client } = useFlow()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  /** `show`: a type that the browser's own viewer opens in another tab. Without it the file is saved. */
  const get = async (show?: "application/pdf") => {
    if (!address) return
    // Opened before the wait: a browser blocks a tab that no press asked for.
    const tab = show ? window.open("", "_blank") : null
    setBusy(true)
    setError("")
    try {
      const url = URL.createObjectURL(new Blob([await client.blob(address)], { type: show ?? "application/octet-stream" }))
      if (tab) tab.location.href = url
      else {
        const link = document.createElement("a")
        link.href = url
        link.download = name
        link.click()
      }
      setTimeout(() => URL.revokeObjectURL(url), tab ? 60_000 : 10_000)
    } catch (e) {
      tab?.close()
      setError(`${(e as ApiError).message} Try again.`)
    }
    setBusy(false)
  }
  return { download: () => get(), open: () => get("application/pdf"), busy, error }
}

/** The start of a text file, as text. Undefined while it is on its way or when it could not be had. */
export function useTextFile(address: string | undefined): string | undefined {
  const { client } = useFlow()
  const [text, setText] = useState<string>()
  useEffect(() => {
    setText(undefined)
    if (!address) return
    const stop = new AbortController()
    client.blob(address, stop.signal).then((blob) => blob.text()).then((all) => { if (!stop.signal.aborted) setText(all) }, () => { /* the download still says what is wrong */ })
    return () => stop.abort()
  }, [client, address])
  return text
}
