import type { KindDef } from "../../../../../src/flow/types.ts"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { fieldTitle } from "../model/records.ts"

export function ColumnPicker({ kind, open, all, shown, onChange, onClose }: { kind: KindDef; open: boolean; all: string[]; shown: string[]; onChange: (names: string[]) => void; onClose: () => void }) {
  const toggle = (name: string, on: boolean) => onChange(all.filter((one) => (one === name ? on : shown.includes(one))))
  return (
    <Dialog open={open} onClose={onClose} title="Columns" testID="columns">
      <div className="of-checks" role="group" aria-label="Columns">
        {all.map((name) => (
          <label key={name}>
            <input type="checkbox" checked={shown.includes(name)} disabled={shown.length === 1 && shown[0] === name} onChange={(e) => toggle(name, e.target.checked)} />
            <span>{fieldTitle(kind, name)}</span>
          </label>
        ))}
      </div>
      <div className="of-rec-actions">
        <Button kind="quiet" onPress={() => onChange([])}>Show the usual ones</Button>
        <Button kind="primary" onPress={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}
