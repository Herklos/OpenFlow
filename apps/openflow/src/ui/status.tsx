import { View } from "react-native"
import { Pill } from "../../../openboard/src/components/ui/pill"
import { useTheme } from "../../../openboard/src/theme"
import type { ColorPalette } from "../../../openboard/src/theme"
import { statusLook, type Tone } from "../model/status.ts"
import { T } from "./text"

export const toneColor = (tone: Tone): keyof ColorPalette => (tone === "neutral" ? "ink3" : tone)

/** Status as a mark and a word, so it never depends on colour. */
export function StatusText({ status, step = "meta" }: { status: string; step?: "meta" | "row" }) {
  const look = statusLook(status)
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <T step={step} color={toneColor(look.tone)} weight="700"><span aria-hidden="true">{look.mark}</span></T>
      <T step={step} color={toneColor(look.tone)} weight="600">{look.label}</T>
    </View>
  )
}

export function StatusPill({ status }: { status: string }) {
  const { theme } = useTheme()
  return (
    <Pill tone={statusLook(status).tone} style={{ paddingHorizontal: theme.space[2], alignSelf: "flex-start" }}>
      <StatusText status={status} />
    </Pill>
  )
}
