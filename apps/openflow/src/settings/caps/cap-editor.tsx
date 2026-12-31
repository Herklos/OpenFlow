import { useEffect, useRef } from "react"
import { Button } from "../../ui/button"
import { Field, Input } from "../../ui/field"

type Props = {
  title: string
  text: string
  onText: (text: string) => void
  onSave: () => void
  onRemove?: () => void
  onClose: () => void
  error?: string
  busy: boolean
  blocked: string
}

/** The cap of one row, changed where it is shown. */
export function CapEditor({ title, text, onText, onSave, onRemove, onClose, error, busy, blocked }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.querySelector("input")?.focus(), [])
  return (
    <div ref={box} className="of-cap" onKeyDown={(e) => { if (e.key === "Escape") onClose() }}>
      <Field label={`Daily cap for ${title}, in dollars`} error={error}>
        <Input value={text} onChange={onText} inputMode="decimal" onEnter={() => { if (!busy && !blocked) onSave() }} />
      </Field>
      <div className="of-cap-actions">
        <Button kind="primary" small busy={busy} disabled={Boolean(blocked)} title={blocked || undefined} onPress={onSave}>Save</Button>
        {onRemove ? <Button small disabled={busy || Boolean(blocked)} title={blocked || undefined} onPress={onRemove}>Remove cap</Button> : null}
        <Button kind="quiet" small onPress={onClose}>Cancel</Button>
      </div>
    </div>
  )
}
