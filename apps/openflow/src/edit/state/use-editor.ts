// The editor's state: the text and its history, validation, the local draft and saving.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { LoadedFlow, Problem } from "../../../../../src/flow/types.ts"
import type { FlowPayload, SaveFlowBody, ValidateBody, ValidatePayload } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import type { Selection } from "../../graph/contract.ts"
import { dropDraft, findDraft, saveDraft } from "../model/draft.ts"
import { parses } from "../model/doc.ts"
import { modelOf, type Model } from "../model/graph.ts"
import { canRedo, canUndo, push, redo, redoLabel, seal, start, textOf, undo, undoLabel } from "../model/history.ts"
import { newFlow } from "../model/kinds.ts"
import { place } from "../model/problems.ts"

export type Props = { name: string; flow: LoadedFlow; source: string; onSaved: (flow: LoadedFlow) => void; onExit: () => void }
export type Conflict = { source: string; hash?: string }
export type Editor = ReturnType<typeof useEditor>

const store = () => (typeof localStorage === "undefined" ? undefined : localStorage)

export function useEditor({ name, flow, source, onSaved }: Props) {
  const app = useFlow()
  const [disk, setDisk] = useState(() => ({ source, hash: source ? flow.hash : "" }))
  const [history, setHistory] = useState(() => start(source || newFlow(name)))
  const [selected, setSelected] = useState<Selection>(null)
  const [checked, setChecked] = useState<{ text: string; problems: Problem[]; def?: LoadedFlow["def"] }>(() => ({ text: source, problems: source ? flow.problems : [], def: flow.def }))
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [draft, setDraft] = useState(() => findDraft(store(), name, source ? flow.hash : "", source || newFlow(name)))
  const text = textOf(history)
  const dirty = text !== disk.source
  const latest = useRef({ text, dirty, base: disk.hash, offered: Boolean(draft) })
  latest.current = { text, dirty, base: disk.hash, offered: Boolean(draft) }

  // The file changed under an editor with nothing of its own to lose: follow it.
  const seen = useRef(flow.hash)
  useEffect(() => {
    // Only a version the page newly hands over counts: after a save, the one it gave before is old.
    if (flow.hash === seen.current) return
    seen.current = flow.hash
    if (flow.hash === disk.hash || !source || latest.current.dirty) return
    setDisk({ source, hash: flow.hash })
    setHistory(start(source))
    setChecked({ text: source, problems: flow.problems, def: flow.def })
  }, [flow, source, disk.hash])

  const last = useRef<Model | undefined>(undefined)
  const model = useMemo(() => {
    const next = modelOf(text, name)
    if (next) last.current = next
    return last.current
  }, [text, name])

  // Ask the server what is wrong, a moment after the last keystroke.
  useEffect(() => {
    if (checked.text === text) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      const body: ValidateBody = { name, source: text }
      app.client.post<ValidatePayload>("/validate", body).then(
        (result) => { if (!stop.signal.aborted) setChecked((prev) => ({ text, problems: result.flow.problems, def: result.flow.def ?? prev.def })) },
        () => { /* the next change, or saving, tries again */ },
      )
    }, 350)
    return () => { clearTimeout(timer); stop.abort() }
  }, [text, name, app.client, checked.text])

  const keep = useCallback(() => {
    const now = latest.current
    if (now.dirty) saveDraft(store(), name, { text: now.text, base: now.base })
    else if (!now.offered) dropDraft(store(), name)
  }, [name])
  useEffect(() => {
    const timer = setTimeout(keep, 500)
    return () => clearTimeout(timer)
  }, [text, disk.hash, keep])
  useEffect(() => {
    window.addEventListener("pagehide", keep)
    return () => { window.removeEventListener("pagehide", keep); keep() }
  }, [keep])

  /** Runs one edit operation on the text. Changes with the same `key` are one undo step. */
  const apply = useCallback((operation: (text: string) => string, label: string, key?: string): boolean => {
    let next: string
    try {
      next = operation(latest.current.text)
      if (!parses(next)) throw new Error("That would not be valid YAML.")
    } catch (error) {
      app.say((error as Error).message)
      return false
    }
    latest.current = { ...latest.current, text: next, dirty: true }
    setDraft(undefined)
    setHistory((h) => push(h, next, label, key))
    return true
  }, [app])

  const save = async (over?: string): Promise<boolean> => {
    if (busy || app.blocked) return false
    const body: SaveFlowBody = { source: latest.current.text }
    const base = over ?? disk.hash
    if (base) body.base_hash = base
    if (!latest.current.dirty && disk.hash && over === undefined) return true
    setBusy(true)
    try {
      const result = await app.client.put<{ flow: LoadedFlow }>(`/flows/${encodeURIComponent(name)}`, body)
      setDisk({ source: body.source, hash: result.flow.hash })
      setChecked({ text: body.source, problems: result.flow.problems, def: result.flow.def })
      setConflict(null)
      latest.current = { ...latest.current, dirty: false }
      dropDraft(store(), name)
      app.say("Saved. Runs already in progress keep the version they started with.")
      app.refresh()
      onSaved(result.flow)
      return true
    } catch (failure) {
      const error = failure as ApiError
      if (error.code === "flow_changed") {
        const found = await app.client.get<FlowPayload>(`/flows/${encodeURIComponent(name)}`).catch(() => null)
        setConflict({ source: found?.source ?? "", hash: found?.flow.hash })
      } else {
        app.say(error.message)
        if (error.problems.length) setChecked((prev) => ({ text: body.source, problems: error.problems, def: prev.def }))
      }
      return false
    } finally { setBusy(false) }
  }

  const problems = useMemo(() => place(checked.problems, model), [checked.problems, model])
  const errors = checked.text === text ? checked.problems.filter((p) => p.severity === "error").length : 0

  return {
    name, text, dirty, model, selected, problems, busy, conflict, draft, errors,
    all: checked.problems,
    checking: checked.text !== text,
    /** The last definition the server could read, with prompt files inlined. */
    def: checked.def,
    blocked: app.blocked,
    say: app.say,
    select: (selection: Selection) => { setHistory(seal); setSelected(selection) },
    apply,
    seal: () => setHistory(seal),
    save,
    canUndo: canUndo(history), canRedo: canRedo(history), undoLabel: undoLabel(history), redoLabel: redoLabel(history),
    undo: () => setHistory(undo),
    redo: () => setHistory(redo),
    restoreDraft: () => { if (draft) apply(() => draft.text, "Restore your draft"); setDraft(undefined) },
    discardDraft: () => { setDraft(undefined); dropDraft(store(), name) },
    discard: () => { latest.current = { ...latest.current, dirty: false, offered: false }; dropDraft(store(), name) },
    takeTheirs: () => {
      if (!conflict) return
      // Their version becomes the file's version; yours stays one undo away.
      setDisk({ source: conflict.source, hash: conflict.hash ?? "" })
      setHistory((h) => push(h, conflict.source, "Load the version on disk"))
      setConflict(null)
    },
    closeConflict: () => setConflict(null),
  }
}
