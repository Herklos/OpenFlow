// The domain editor's state: the text and its history, validation, the local draft and saving.
// It behaves as the flow editor's does (edit/state/use-editor.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Problem } from "../../../../src/flow/types.ts"
import type { DomainPayload, SaveDomainBody, ValidateDomainPayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { parses } from "../edit/model/doc.ts"
import { dropDraft, findDraft, saveDraft } from "../edit/model/draft.ts"
import { canRedo, canUndo, push, redo, redoLabel, seal, start, textOf, undo, undoLabel } from "../edit/model/history.ts"
import { readDomain, type Raw } from "./model.ts"

export type Conflict = { source: string; hash?: string }
export type DomainEditor = ReturnType<typeof useDomainEditor>

const store = () => (typeof localStorage === "undefined" ? undefined : localStorage)

export function useDomainEditor(name: string, payload: DomainPayload) {
  const app = useFlow()
  const path = `/domains/${encodeURIComponent(name)}`
  // Flow and domain drafts share the store, so a domain's key says so.
  const key = `domain:${name}`
  const [disk, setDisk] = useState(() => ({ source: payload.source, hash: payload.hash }))
  const [history, setHistory] = useState(() => start(payload.source))
  const [checked, setChecked] = useState<{ text: string; problems: Problem[] }>(() => ({ text: payload.source, problems: payload.domain.problems }))
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [draft, setDraft] = useState(() => findDraft(store(), key, payload.hash, payload.source))
  const text = textOf(history)
  const dirty = text !== disk.source
  const latest = useRef({ text, dirty, base: disk.hash, offered: Boolean(draft) })
  latest.current = { text, dirty, base: disk.hash, offered: Boolean(draft) }

  // The file changed under an editor with nothing of its own to lose: follow it.
  const seen = useRef(payload.hash)
  useEffect(() => {
    if (payload.hash === seen.current) return
    seen.current = payload.hash
    if (payload.hash === disk.hash || latest.current.dirty) return
    setDisk({ source: payload.source, hash: payload.hash })
    setHistory(start(payload.source))
    setChecked({ text: payload.source, problems: payload.domain.problems })
  }, [payload, disk.hash])

  const last = useRef<Raw>({})
  const data = useMemo(() => {
    const next = readDomain(text)
    if (next) last.current = next
    return { raw: last.current, readable: Boolean(next) }
  }, [text])

  useEffect(() => {
    if (checked.text === text) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      app.client.post<ValidateDomainPayload>(`${path}/validate`, { source: text }).then(
        (result) => { if (!stop.signal.aborted) setChecked({ text, problems: result.domain.problems }) },
        () => { /* the next change, or saving, tries again */ },
      )
    }, 350)
    return () => { clearTimeout(timer); stop.abort() }
  }, [text, path, app.client, checked.text])

  const keep = useCallback(() => {
    const now = latest.current
    if (now.dirty) saveDraft(store(), key, { text: now.text, base: now.base })
    else if (!now.offered) dropDraft(store(), key)
  }, [key])
  useEffect(() => {
    const timer = setTimeout(keep, 500)
    return () => clearTimeout(timer)
  }, [text, disk.hash, keep])
  useEffect(() => {
    window.addEventListener("pagehide", keep)
    return () => { window.removeEventListener("pagehide", keep); keep() }
  }, [keep])

  const record = (next: string, label: string, merge?: string) => {
    latest.current = { ...latest.current, text: next, dirty: true }
    setDraft(undefined)
    setHistory((h) => push(h, next, label, merge))
  }
  /** Runs one edit operation on the text. Changes with the same `merge` key are one undo step. */
  const apply = (operation: (text: string) => string, label: string, merge?: string): boolean => {
    let next: string
    try {
      next = operation(latest.current.text)
      if (!parses(next)) throw new Error("That would not be valid YAML.")
    } catch (error) {
      app.say((error as Error).message)
      return false
    }
    record(next, label, merge)
    return true
  }

  const save = async (over?: string): Promise<boolean> => {
    if (busy || app.blocked) return false
    const body: SaveDomainBody = { source: latest.current.text }
    const base = over ?? disk.hash
    if (base) body.base_hash = base
    if (!latest.current.dirty && over === undefined) return true
    setBusy(true)
    try {
      await app.client.put(path, body)
      const found = await app.client.get<DomainPayload>(path)
      setDisk({ source: body.source, hash: found.hash })
      setChecked({ text: body.source, problems: found.domain.problems })
      setConflict(null)
      latest.current = { ...latest.current, dirty: false }
      dropDraft(store(), key)
      app.say("Saved.")
      app.refresh()
      return true
    } catch (failure) {
      const error = failure as ApiError
      if (error.code === "domain_changed") {
        const found = await app.client.get<DomainPayload>(path).catch(() => null)
        setConflict({ source: found?.source ?? "", hash: found?.hash })
      } else {
        app.say(error.message)
        if (error.problems.length) setChecked({ text: body.source, problems: error.problems })
      }
      return false
    } finally { setBusy(false) }
  }

  return {
    name, text, dirty, data: data.raw, readable: data.readable, busy, conflict, draft,
    problems: checked.problems,
    errors: checked.text === text ? checked.problems.filter((p) => p.severity === "error").length : 0,
    checking: checked.text !== text,
    blocked: app.blocked,
    say: app.say,
    apply,
    /** Text typed in the YAML tab, which need not parse on the way. */
    write: (next: string) => record(next, "Edit YAML", "yaml"),
    seal: () => setHistory(seal),
    save,
    canUndo: canUndo(history), canRedo: canRedo(history), undoLabel: undoLabel(history), redoLabel: redoLabel(history),
    undo: () => setHistory(undo),
    redo: () => setHistory(redo),
    restoreDraft: () => { if (draft) record(draft.text, "Restore your draft"); setDraft(undefined) },
    discardDraft: () => { setDraft(undefined); dropDraft(store(), key) },
    discard: () => { latest.current = { ...latest.current, dirty: false, offered: false }; dropDraft(store(), key) },
    takeTheirs: () => {
      if (!conflict) return
      setDisk({ source: conflict.source, hash: conflict.hash ?? "" })
      setHistory((h) => push(h, conflict.source, "Load the version on disk"))
      setConflict(null)
    },
    closeConflict: () => setConflict(null),
  }
}
