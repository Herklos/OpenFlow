import { useState } from "react"
import { View } from "react-native"
import { Button } from "../../../openboard/src/components/ui/button"
import { Field } from "../../../openboard/src/components/ui/form/field"
import { Textarea } from "../../../openboard/src/components/ui/form/input"
import { useTheme } from "../../../openboard/src/theme"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useGesture } from "../api/use-gesture.ts"
import { coerceForm, initialForm, type FormValues } from "../model/inputs.ts"
import { InputsForm } from "./inputs-form"
import { dim, Row } from "./parts"
import { T } from "./text"

/** A waiting request: what is asked, the choices, a note and any fields. */
export function DecideForm({ need }: { need: NeedItem }) {
  const { theme } = useTheme()
  const { blocked } = useFlow()
  const { send, busy, error } = useGesture()
  const [note, setNote] = useState("")
  const [values, setValues] = useState<FormValues>(() => initialForm(need.request.fields))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState("")
  const [sent, setSent] = useState("")
  const decide = async (choice: string, label: string) => {
    // Rejecting or skipping does not need the fields an approval asks for.
    const result = coerceForm(need.request.fields, values)
    const strict = choice !== "reject" && choice !== "fail" && choice !== "skip"
    setErrors(strict ? result.errors : {})
    if (strict && Object.keys(result.errors).length) return
    setPicked(choice)
    const done = await send({ type: "decide", run: need.run, node: need.node, index: need.index, choice, note: note.trim() || undefined, fields: result.inputs }, `Sent: ${label}.`)
    if (done) setSent(label)
  }
  if (sent) return <T step="row" color="ink2" alert>You chose {sent}. Waiting for the run to pick it up.</T>
  const hints = need.request.options.filter((o) => o.description)
  return (
    <View style={{ gap: theme.space[3] }}>
      <T style={{ whiteSpace: "pre-wrap" } as object}>{need.request.prompt}</T>
      <InputsForm specs={need.request.fields} values={values} errors={errors} onChange={setValues} />
      <Field label="Note (optional)">
        <Textarea value={note} onChangeText={setNote} numberOfLines={2} accessibilityLabel="Note" />
      </Field>
      {hints.map((o) => <T key={o.id} step="meta" color="ink3">{o.label}: {o.description}</T>)}
      <Row>
        {need.request.options.map((option, i) => (
          <Button
            key={option.id}
            variant={option.recommended || (i === 0 && !need.request.options.some((o) => o.recommended)) ? "accent" : "secondary"}
            disabled={Boolean(blocked) || Boolean(busy)}
            style={dim(Boolean(blocked))}
            busy={Boolean(busy) && picked === option.id}
            onPress={() => { void decide(option.id, option.label) }}
          >
            {option.label}
          </Button>
        ))}
      </Row>
      {blocked ? <T step="meta" color="ink3">{blocked}</T> : null}
      {error ? <T step="row" color="danger" alert>{error}</T> : null}
    </View>
  )
}
