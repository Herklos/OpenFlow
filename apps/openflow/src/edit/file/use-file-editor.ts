// The state of an editor of one file, a domain's or a kind's: the text and its history, validation, the local draft
// and saving. It behaves as the flow editor's does (edit/state/use-editor.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Problem } from "../../../../../src/flow/types.ts"
import type { ApiError, Client } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { parses, read, type Plain, type Raw } from "../model/doc.ts"
import type { Path } from "../model/fields.ts"
import { canRedo, canUndo, push, redo, redoLabel, seal, start, textOf, undo, undoLabel } from "../model/history.ts"
import { dropDraft, findDraft, saveDraft } from "../state/draft.ts"
import { setAt } from "./ops.ts"

export type OnDisk = { source: string; hash: string; problems: Problem[] }
/** How a file of one sort is read, checked and written. */
export type FileSort = {
  /** Drafts of all editors share one store: "domain:sales". */
  key: string
  /** The error code of a save that lost to another. */
  changed: string
  load: (client: Client) => Promise<OnDisk>
  check: (client: Client, source: string) => Promise<Problem[]>
  /** Gives what to say when it is saved. `extra` is what the caller of `save` passed along. */
  put: (client: Client, body: { source: string; base_hash?: string }, extra: unknown) => Promise<string>
  /** Changes one value of the text. */
  set?: (source: string, path: Path, value: Plain | undefined) => string
}

export type Conflict = { source: string; hash?: string }
export type FileEditor = ReturnType<typeof useFileEditor>

const store = () => (typeof localStorage === "undefined" ? undefined : localStorage)

export function useFileEditor(name: string, payload: OnDisk, sort: FileSort) {
  const app = useFlow()
  const { key } = sort
  const how = useRef(sort)
  how.current = sort
  const [disk, setDisk] = useState(() => ({ source: payload.source, hash: payload.hash }))
  const [history, setHistory] = useState(() => start(payload.source))
  const [checked, setChecked] = useState<{ text: string; problems: Problem[] }>(() => ({ text: payload.source, problems: payload.problems }))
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
    setChecked({ text: payload.source, problems: payload.problems })
  }, [payload, disk.hash])

  const last = useRef<Raw>({})
  const data = useMemo(() => {
    const next = read(text)
    if (next) last.current = next
    return { raw: last.current, readable: Boolean(next) }
  }, [text])

  useEffect(() => {
    if (checked.text === text) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      how.current.check(app.client, text).then(
        (problems) => { if (!stop.signal.aborted) setChecked({ text, problems }) },
        () => { /* the next change, or saving, tries again */ },
      )
    }, 350)
    return () => { clearTimeout(timer); stop.abort() }
  }, [text, app.client, checked.text])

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

  const save = async (over?: string, extra?: unknown): Promise<boolean> => {
    if (busy || app.blocked) return false
    const body: { source: string; base_hash?: string } = { source: latest.current.text }
    const base = over ?? disk.hash
    if (base) body.base_hash = base
    if (!latest.current.dirty && over === undefined) return true
    setBusy(true)
    try {
      const said = await how.current.put(app.client, body, extra)
      const found = await how.current.load(app.client)
      setDisk({ source: body.source, hash: found.hash })
      setChecked({ text: body.source, problems: found.problems })
      setConflict(null)
      latest.current = { ...latest.current, dirty: false }
      dropDraft(store(), key)
      app.say(said)
      app.refresh()
      return true
    } catch (failure) {
      const error = failure as ApiError
      if (error.code === how.current.changed) {
        const found = await how.current.load(app.client).catch(() => null)
        setConflict({ source: found?.source ?? "", hash: found?.hash })
      } else {
        app.say(error.message)
        if (error.problems.length) setChecked({ text: body.source, problems: error.problems })
      }
      return false
    } finally { setBusy(false) }
  }

  return {
    name, text, dirty, saved: disk.source, set: sort.set ?? setAt, data: data.raw, readable: data.readable, busy, conflict, draft,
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
