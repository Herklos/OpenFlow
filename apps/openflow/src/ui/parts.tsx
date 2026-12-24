import type { ReactNode } from "react"
import { Link, type Href } from "expo-router"
import { View } from "react-native"
import { Card } from "../../../openboard/src/components/ui/card"
import { ErrorState } from "../../../openboard/src/components/ui/feedback/state"
import { useTheme } from "../../../openboard/src/theme"
import type { Problem } from "../../../../src/flow/types.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { T } from "./text"

/** The shared button keeps its accent fill when disabled, so dim it here. */
export const dim = (off: boolean) => (off ? { opacity: 0.45 } : undefined)

export function Row({ children, gap = 8, wrap = true, style }: { children: ReactNode; gap?: number; wrap?: boolean; style?: object }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", flexWrap: wrap ? "wrap" : "nowrap", gap }, style]}>{children}</View>
}

export function TextLink({ href, children, step = "row", label }: { href: Href; children: ReactNode; step?: "meta" | "row" | "body" | "card"; label?: string }) {
  return (
    <Link href={href} aria-label={label}>
      <T step={step} color="accent" weight="600">{children}</T>
    </Link>
  )
}

export function LoadError({ error }: { error: ApiError }) {
  const flow = useFlow()
  const denied = error.status === 401 || error.status === 403
  const message = denied ? "This page has no valid token. Open the address that openflow web printed." : error.next ? `${error.message} ${error.next}` : error.message
  return <ErrorState title={denied ? "Not signed in" : "Could not load this"} message={message} onRetry={flow.refresh} />
}

export function Problems({ problems }: { problems: Problem[] }) {
  const { theme } = useTheme()
  if (!problems.length) return null
  const errors = problems.some((p) => p.severity === "error")
  return (
    <Card tone={errors ? "danger" : "warn"} padding="compact">
      <View role="list" accessibilityLabel="Problems" style={{ gap: theme.space[2] }}>
        {problems.map((p, i) => (
          <View role="listitem" key={i}>
            <T step="row" weight="600">{p.severity === "error" ? "Error" : "Warning"} at {p.path || "the file"}</T>
            <T step="row" color="ink2">{p.message}</T>
          </View>
        ))}
      </View>
    </Card>
  )
}

export function Notice({ tone, children }: { tone: "info" | "warn" | "danger"; children: ReactNode }) {
  const { theme } = useTheme()
  const soft = tone === "info" ? theme.colors.infoSoft : tone === "warn" ? theme.colors.warnSoft : theme.colors.dangerSoft
  return (
    <View role="status" style={{ backgroundColor: soft, borderColor: theme.colors[tone], borderLeftWidth: 3, paddingHorizontal: theme.space[4], paddingVertical: theme.space[2] }}>
      <T step="row">{children}</T>
    </View>
  )
}
