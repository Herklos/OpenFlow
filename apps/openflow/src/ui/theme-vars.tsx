import { useLayoutEffect } from "react"
import { useTheme } from "../../../openboard/src/theme"

/** Hands the theme to the few plain CSS rules in web.css. */
export function ThemeVars() {
  const { theme } = useTheme()
  useLayoutEffect(() => {
    const root = document.documentElement.style
    root.setProperty("--of-surface", theme.colors.surface1)
    root.setProperty("--of-ink", theme.colors.ink)
    root.setProperty("--of-border", theme.colors.borderStrong)
    root.setProperty("--of-accent", theme.colors.accent)
  }, [theme])
  return null
}
