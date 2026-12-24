// Whether the lanes are open and how tall they are, remembered in this browser.
import { useState } from "react"

export type Prefs = { open: boolean; height: number }
const KEY = "openflow.replay"
export const MIN_HEIGHT = 96

export const maxHeight = () => (typeof window === "undefined" ? 600 : Math.round(window.innerHeight * 0.6))

function read(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Prefs> | null
    return { open: saved?.open === true, height: Number(saved?.height) || 220 }
  } catch {
    return { open: false, height: 220 }
  }
}

export function usePrefs(): [Prefs, (next: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState(read)
  const change = (next: Partial<Prefs>) => setPrefs((now) => {
    const all = { ...now, ...next }
    all.height = Math.min(maxHeight(), Math.max(MIN_HEIGHT, Math.round(all.height)))
    try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* private mode: kept for this visit */ }
    return all
  })
  return [prefs, change]
}
