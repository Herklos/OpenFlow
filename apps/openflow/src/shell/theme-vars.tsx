import { useLayoutEffect } from "react"
import { useTheme } from "../../../openboard/src/theme"
import { paletteOf } from "../ui/palette.ts"

/** Hands the palette to the style sheets. */
export function ThemeVars() {
  const { scheme } = useTheme()
  useLayoutEffect(() => {
    const p = paletteOf(scheme)
    const root = document.documentElement.style
    const vars: Record<string, string> = {
      panel: p.panel, plate: p.plate, groove: p.groove, ink: p.ink, ink2: p.ink2, "on-ink": p.onInk, hover: p.hover,
      running: p.running, waiting: p.waiting, "waiting-fill": p.waitingFill, done: p.done, failed: p.failed,
      // Track that carries no state yet: darker than a border, so the shape reads on the panel.
      rail: `color-mix(in srgb, ${p.ink2} 48%, ${p.panel})`,
    }
    for (const [name, value] of Object.entries(vars)) root.setProperty(`--${name}`, value)
  }, [scheme])
  return null
}
