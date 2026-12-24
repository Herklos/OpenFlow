import { useState } from "react"
import { useRouter } from "expo-router"
import { View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Dialog } from "../../../openboard/src/components/ui/dialog"
import { SkeletonText } from "../../../openboard/src/components/ui/feedback/skeleton"
import { useTheme } from "../../../openboard/src/theme"
import type { FlowDef } from "../../../../src/flow/types.ts"
import type { FlowPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { useResource } from "../api/use-resource.ts"
import { coerceForm, initialForm, type FormValues } from "../model/inputs.ts"
import { InputsForm } from "./inputs-form"
import { LoadError } from "./parts"
import { T } from "./text"

function RunForm({ def, onClose }: { def: FlowDef; onClose: () => void }) {
  const { theme } = useTheme()
  const router = useRouter()
  const [values, setValues] = useState<FormValues>(() => initialForm(def.inputs))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { send, busy, error } = useGesture()
  const start = async () => {
    const result = coerceForm(def.inputs, values)
    setErrors(result.errors)
    if (Object.keys(result.errors).length) return
    const sent = await send({ type: "start", flow: def.name, inputs: result.inputs, trigger: "manual" }, `Started ${def.name}.`)
    if (!sent) return
    onClose()
    if (sent.run) router.push(`/run?id=${encodeURIComponent(sent.run)}`)
  }
  return (
    <View style={{ gap: theme.space[4] }}>
      {Object.keys(def.inputs).length ? <InputsForm specs={def.inputs} values={values} errors={errors} onChange={setValues} /> : <T color="ink2">This flow takes no inputs.</T>}
      {error ? <T step="row" color="danger" alert>{error}</T> : null}
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: theme.space[2] }}>
        <Button variant="ghost" onPress={onClose}>Cancel</Button>
        <Button busy={busy === "start"} onPress={() => { void start() }}>Start run</Button>
      </View>
    </View>
  )
}

export function RunDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const flow = useFlow()
  const found = useResource<FlowPayload>(flow.client, name ? `/flows/${encodeURIComponent(name)}` : null, "")
  const def = found.data?.flow.def
  return (
    <Dialog open={Boolean(name)} onClose={onClose} title={`Run ${def?.title ?? name}`} testID="run-dialog">
      {found.error ? <LoadError error={found.error} /> : def ? <RunForm def={def} onClose={onClose} /> : found.loading ? <SkeletonText /> : <T color="ink2">Fix the problems in this flow before running it.</T>}
    </Dialog>
  )
}
