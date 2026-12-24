import type { ReactNode } from "react"
import { Dialog as Base } from "../../../openboard/src/components/ui/dialog"
import { useViewport } from "../../../openboard/src/theme"

/** OpenBoard's focus trap, inert page and Escape handling, drawn by OpenFlow's CSS. */
export function Dialog({ open, onClose, title, children, testID, sheet, wide }: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  testID?: string
  sheet?: boolean
  wide?: boolean
}) {
  const { isPhone } = useViewport()
  return (
    <Base open={open} onClose={onClose} title={title} testID={testID} asSheet={sheet ?? isPhone} className={wide ? "dialog wide" : "dialog"}>
      {children}
    </Base>
  )
}
