import { useEffect, useRef, type ReactNode } from "react"
import { Dialog as Base } from "../../../openboard/src/components/ui/dialog"
import { useViewport } from "../../../openboard/src/theme"

/** OpenBoard's focus trap, inert page and Escape handling, drawn by OpenFlow's CSS. */
export function Dialog({ open, onClose, title, children, testID, sheet, wide, full, focusSelector }: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  testID?: string
  sheet?: boolean
  wide?: boolean
  /** As wide as the window allows, for two things side by side. */
  full?: boolean
  /** What takes focus on opening. Default: the first control; on a phone sheet the Close button, so no keyboard opens. */
  focusSelector?: string
}) {
  const { isPhone } = useViewport()
  const asSheet = sheet ?? isPhone
  // Back in the browser leaves the page the dialog belongs to.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const left = () => close.current()
    window.addEventListener("popstate", left)
    return () => window.removeEventListener("popstate", left)
  }, [open])
  return (
    <Base open={open} onClose={onClose} title={title} testID={testID} asSheet={asSheet} focusSelector={focusSelector ?? (isPhone && asSheet ? '[aria-label="Close"]' : undefined)} className={full ? "dialog wide full" : wide ? "dialog wide" : "dialog"}>
      {children}
    </Base>
  )
}
