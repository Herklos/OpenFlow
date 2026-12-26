// Takes a table to a spreadsheet: copied as text that pastes into cells, or saved as a file.
import { useFlow } from "../api/live.tsx"
import { asCsv, asTabs, fileName, type Cell } from "../data/sheet.ts"
import { Button } from "../ui/button"

export type Sheet = { name: string; rows: () => Cell[][] }

export function useSheet({ name, rows }: Sheet) {
  const { say } = useFlow()
  const copy = () => { void Promise.resolve().then(() => navigator.clipboard.writeText(asTabs(rows()))).then(() => say("Copied. Paste it in a spreadsheet."), () => say("Could not copy. Save it as a file instead.")) }
  const save = () => {
    // The mark at the start tells a spreadsheet that the text is UTF-8.
    const url = URL.createObjectURL(new Blob(["\ufeff", asCsv(rows())], { type: "text/csv" }))
    Object.assign(document.createElement("a"), { href: url, download: fileName(name) }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return { copy, save }
}

export function SheetTools(props: Sheet) {
  const { copy, save } = useSheet(props)
  return (
    <div className="of-sheet">
      <Button small kind="quiet" label={`Copy table, ${props.name}`} onPress={copy}>Copy table</Button>
      <Button small kind="quiet" label={`Save as CSV, ${props.name}`} onPress={save}>Save as CSV</Button>
    </div>
  )
}

export const PrintButton = ({ small }: { small?: boolean }) => <Button small={small} onPress={() => window.print()}>Print</Button>
