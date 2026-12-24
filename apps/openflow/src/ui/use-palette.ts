import { useTheme } from "../../../openboard/src/theme"
import { paletteOf, type Palette } from "./palette.ts"

export function usePalette(): Palette & { scheme: "light" | "dark" } {
  const { scheme } = useTheme()
  return { ...paletteOf(scheme), scheme }
}
