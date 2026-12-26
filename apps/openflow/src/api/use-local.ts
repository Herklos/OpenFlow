// Something remembered in this browser, shared by every part of the page that reads it, and by its other tabs.
import { useSyncExternalStore } from "react"

const changed = new EventTarget()

export function readLocal(key: string): string {
  try { return localStorage.getItem(key) ?? "" } catch { return "" }
}

export function writeLocal(key: string, value: string): void {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key) } catch { /* private mode: not kept */ }
  changed.dispatchEvent(new Event("change"))
}

function listen(tell: () => void) {
  changed.addEventListener("change", tell)
  window.addEventListener("storage", tell)
  return () => { changed.removeEventListener("change", tell); window.removeEventListener("storage", tell) }
}

export const useLocal = (key: string): string => useSyncExternalStore(listen, () => readLocal(key), () => "")

export const ME = "openflow.me"
/** Who the reader said they are, or "". */
export const useMe = (): string => useLocal(ME)
