// The editor's keyboard: save, undo, redo, delete and escape.
import { useEffect, useRef } from "react"

export type Keys = { save: () => void; undo: () => void; redo: () => void; remove: () => void; escape: () => void }

export function useKeys(keys: Keys) {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable]"))
      const command = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (command && key === "s") { e.preventDefault(); latest.current.save(); return }
      if (command && (key === "z" || key === "y")) {
        e.preventDefault()
        if (e.shiftKey || key === "y") latest.current.redo()
        else latest.current.undo()
        return
      }
      // Dialogs and menus handle their own keys, as does the graph when it used one.
      if (e.defaultPrevented || command || e.altKey || target?.closest('[role="dialog"], [role="menu"]')) return
      if (e.key === "Escape") {
        if (typing) target!.blur()
        else latest.current.escape()
      } else if ((e.key === "Delete" || e.key === "Backspace") && !typing) {
        e.preventDefault()
        latest.current.remove()
      }
    }
    window.addEventListener("keydown", down)
    return () => window.removeEventListener("keydown", down)
  }, [])
}
