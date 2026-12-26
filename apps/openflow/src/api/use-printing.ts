// Whether the page is being printed. What is folded or cut on screen is drawn whole on paper.
import { useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

let printing = false
const told = new Set<() => void>()
const set = (next: boolean) => {
  printing = next
  // The browser takes the page as it stands when the event is over.
  flushSync(() => told.forEach((tell) => tell()))
}
const start = () => set(true)
const end = () => set(false)

function listen(tell: () => void) {
  if (!told.size) { window.addEventListener("beforeprint", start); window.addEventListener("afterprint", end) }
  told.add(tell)
  return () => {
    told.delete(tell)
    if (!told.size) { window.removeEventListener("beforeprint", start); window.removeEventListener("afterprint", end) }
  }
}

export const usePrinting = (): boolean => useSyncExternalStore(listen, () => printing, () => false)
