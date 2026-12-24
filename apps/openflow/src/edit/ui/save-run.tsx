// "Save and run": writes the file when it changed, then starts a run of it.
import { useEffect, useState } from "react"
import { useRouter } from "expo-router"
import { useGesture } from "../../api/use-gesture.ts"
import { RunDialog } from "../../forms/run-dialog"
import { Button } from "../../ui"
import type { Editor } from "../state/use-editor.ts"

export function SaveRun({ editor, why }: { editor: Editor; why: string }) {
  const router = useRouter()
  const { send, busy, error } = useGesture()
  const [asking, setAsking] = useState(false)
  useEffect(() => { if (error) editor.say(error) }, [error])

  const run = async () => {
    if (!(await editor.save())) return
    if (Object.keys(editor.model!.def.inputs).length) return setAsking(true)
    const sent = await send({ type: "start", flow: editor.name, inputs: {}, trigger: "manual" }, `Started ${editor.name}.`)
    if (sent?.run) router.push(`/run?id=${encodeURIComponent(sent.run)}`)
  }

  return (
    <>
      <Button busy={editor.busy || busy === "start"} disabled={Boolean(why)} title={why || undefined} onPress={() => { void run() }}>Save and run</Button>
      {asking ? <RunDialog name={editor.name} onClose={() => setAsking(false)} /> : null}
    </>
  )
}
