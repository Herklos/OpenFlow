// The domain editor (/domain?name=x&edit=1): settings and screens as forms, or the YAML itself.
import { useState } from "react"
import type { ScreenType } from "../../../../src/flow/types.ts"
import type { DomainPayload, FlowsPayload, ValidateDomainPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { useSplitWide } from "../blocks/split"
import { FileFrame, type Deleted } from "../edit/file/file-frame"
import { useFileEditor, type FileSort } from "../edit/file/use-file-editor.ts"
import { DomainForm } from "./domain-form"
import { addScreen, move, remove, screenName, screensOf, set, valueAt } from "./model.ts"
import { ScreenForm } from "./screen-form"
import { ScreenList, type Picked } from "./screen-list"

function sortOf(name: string): FileSort {
  const path = `/domains/${encodeURIComponent(name)}`
  return {
    key: `domain:${name}`, changed: "domain_changed", set,
    load: async (client) => { const found = await client.get<DomainPayload>(path); return { source: found.source, hash: found.hash, problems: found.domain.problems } },
    check: async (client, source) => (await client.post<ValidateDomainPayload>(`${path}/validate`, { source })).domain.problems,
    put: async (client, body) => { await client.put(path, body); return "Saved." },
  }
}

export function DomainEditScreen({ name, payload, onExit }: { name: string; payload: DomainPayload; onExit: () => void }) {
  const app = useFlow()
  const editor = useFileEditor(name, { source: payload.source, hash: payload.hash, problems: payload.domain.problems }, sortOf(name))
  const found = useResource<FlowsPayload>(app.client, "/flows", flowsKey(app.live))
  const flows = found.data?.flows ?? []
  const wide = useSplitWide()
  const [picked, setPicked] = useState<Picked>(null)
  const [deleted, setDeleted] = useState<Deleted | null>(null)
  const screens = screensOf(editor.data)
  // Wide, something is always shown; narrow, the list is, until something is picked.
  const chosen: Picked = typeof picked === "number" ? (screens.length ? Math.min(picked, screens.length - 1) : "domain") : picked
  const shown: Picked = chosen ?? (wide ? "domain" : null)

  const act = (operation: (text: string) => string, label: string): boolean => {
    const done = editor.apply(operation, label)
    editor.seal()
    return done
  }
  const add = (type: ScreenType) => { if (act((text) => addScreen(text, type), `Add a ${screenName(type)} screen`)) setPicked(screens.length) }
  const reorder = (from: number, to: number) => {
    if (act((text) => move(text, ["screens"], from, to), "Move a screen") && chosen === from) setPicked(to)
  }
  const drop = (index: number) => {
    const screen = screens[index]!
    const label = typeof screen.title === "string" && screen.title ? screen.title : screenName(screen.type)
    let after = ""
    if (!act((text) => (after = remove(text, ["screens"], index)), `Delete ${label}`)) return
    setDeleted({ name: `the screen ${label}`, text: after })
    if (chosen === index) setPicked(null)
  }

  const title = valueAt(editor.data, ["title"])
  const screen = typeof shown === "number" ? screens[shown] : undefined
  return (
    <FileFrame
      editor={editor} title={typeof title === "string" && title ? title : name} label="Domain and screens" onExit={onExit}
      onBack={() => setPicked(null)} onStatus={() => setPicked("domain")} deleted={deleted}
      list={<ScreenList editor={editor} picked={shown} onPick={setPicked} onAdd={add} onMove={reorder} onRemove={drop} />}
      detail={shown === null ? null : screen ? <ScreenForm key={shown} editor={editor} index={shown as number} screen={screen} flows={flows} /> : <DomainForm editor={editor} flows={flows} />}
    />
  )
}
