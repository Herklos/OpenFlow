import type { ReactNode } from "react"
import { Text, type StyleProp, type TextStyle } from "react-native"
import { useTheme } from "../../../openboard/src/theme"
import type { ColorPalette, TypographyScale } from "../../../openboard/src/theme"
import { textStyle } from "../../../openboard/src/components/ui/text-style"

export type TProps = {
  step?: keyof TypographyScale
  color?: keyof ColorPalette
  weight?: "400" | "500" | "600" | "700"
  mono?: boolean
  lines?: number
  level?: 1 | 2 | 3
  alert?: boolean
  style?: StyleProp<TextStyle>
  children?: ReactNode
}

export function T({ step = "body", color = "ink", weight = "400", mono, lines, level, alert, style, children }: TProps) {
  const { theme } = useTheme()
  const base = textStyle(theme, step, theme.colors[color], weight)
  return (
    <Text
      numberOfLines={lines}
      {...(level ? { accessibilityRole: "header" as const, "aria-level": level } : alert ? { accessibilityRole: "alert" as const } : {})}
      style={[base, mono ? { fontFamily: theme.fonts.mono } : null, { overflowWrap: "anywhere" } as object, style]}
    >
      {children}
    </Text>
  )
}

/** Preformatted record text. Always rendered as text, never as markup. */
export function Code({ children, max = 320, label }: { children: string; max?: number; label?: string }) {
  const { theme } = useTheme()
  return (
    <pre aria-label={label} tabIndex={0} style={{ margin: 0, padding: 12, maxHeight: max, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: theme.colors.surface2, color: theme.colors.ink, borderRadius: theme.radius.control, fontFamily: theme.fonts.mono, fontSize: 12, lineHeight: "18px" }}>
      {children}
    </pre>
  )
}
