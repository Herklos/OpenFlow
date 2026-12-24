import { useEffect, useState, type ReactNode } from "react"
import { Link, usePathname, type Href } from "expo-router"
import { Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Button } from "../../../openboard/src/components/ui/button"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import { useFlow } from "../api/live.tsx"
import { Notice } from "./parts"
import { T } from "./text"

const NAV: { href: Href & string; label: string; match: string[] }[] = [
  { href: "/", label: "Flows", match: ["/", "/flow"] },
  { href: "/runs", label: "Runs", match: ["/runs", "/run"] },
  { href: "/needs", label: "Needs me", match: ["/needs"] },
]

function NavLink({ item, phone }: { item: (typeof NAV)[number]; phone: boolean }) {
  const { theme } = useTheme()
  const pathname = usePathname()
  const { needs } = useFlow()
  const on = item.match.includes(pathname)
  const count = item.href === "/needs" ? needs.length : 0
  return (
    <Link href={item.href} asChild>
      <Pressable
        accessibilityRole="link"
        aria-current={on ? "page" : undefined}
        aria-label={count ? `${item.label}, ${count} waiting` : item.label}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, flex: phone ? 1 : undefined, minHeight: phone ? 52 : 32, paddingHorizontal: 12, borderRadius: theme.radius.control, backgroundColor: on ? theme.colors.accentSoft : "transparent" }}
      >
        <T step="row" color={on ? "accent" : "ink2"} weight={on ? "700" : "500"}>{item.label}</T>
        {count ? (
          <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: theme.colors.warn, alignItems: "center", justifyContent: "center" }}>
            <T step="section" color="surface1" weight="700">{count}</T>
          </View>
        ) : null}
      </Pressable>
    </Link>
  )
}

/** A small flow mark: two nodes joined by an edge, one of them looping back. */
function Mark() {
  const { theme } = useTheme()
  const c = theme.colors.accent
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round">
      <rect x="1.5" y="3" width="7" height="7" rx="2" fill={c} />
      <rect x="13.5" y="12" width="7" height="7" rx="2" />
      <path d="M8.5 6.5h4a4 4 0 0 1 4 4v1.5" />
    </svg>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { theme, scheme, setPreference } = useTheme()
  const { isPhone } = useViewport()
  const insets = useSafeAreaInsets()
  const flow = useFlow()
  // Screens read the query string, which the static HTML cannot know: render them after hydration.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const readOnly = flow.info && !flow.info.write
  const nav = NAV.map((item) => <NavLink key={item.href} item={item} phone={isPhone} />)
  return (
    <View testID="app-shell" style={{ flex: 1, minHeight: 0, backgroundColor: theme.colors.bg }}>
      <title>OpenFlow</title>
      <View role="banner" style={{ height: theme.layout.barH + insets.top, paddingTop: insets.top, flexDirection: "row", alignItems: "center", gap: theme.space[4], paddingHorizontal: theme.space[4], backgroundColor: theme.colors.surface1, borderBottomWidth: 1, borderColor: theme.colors.border }}>
        <Link href="/" aria-label="OpenFlow, flows">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Mark />
            <T step="card" weight="700">OpenFlow</T>
          </View>
        </Link>
        {isPhone ? null : <View role="navigation" aria-label="Primary" style={{ flexDirection: "row", gap: 4 }}>{nav}</View>}
        <View style={{ flex: 1, minWidth: 0, alignItems: "flex-end" }}>
          {flow.info && !isPhone ? <T step="meta" color="ink3" lines={1}>{flow.info.project}</T> : null}
        </View>
        <Button variant="ghost" size="sm" accessibilityLabel={`Switch to ${scheme === "dark" ? "light" : "dark"} theme`} onPress={() => setPreference(scheme === "dark" ? "light" : "dark")}>
          {scheme === "dark" ? "Light" : "Dark"}
        </Button>
      </View>
      {flow.live.connection === "denied" ? <Notice tone="danger">This page has no valid token. Open the address that openflow web printed.</Notice> : null}
      {flow.info && !flow.hostRunning ? <Notice tone="warn">No host is running. Actions are queued and apply when one starts.</Notice> : null}
      {readOnly ? <Notice tone="info">Read-only: you can look, but starting, deciding and editing are turned off.</Notice> : null}
      {flow.live.connection === "polling" ? <Notice tone="info">Live updates are down. Checking every few seconds.</Notice> : null}
      <View role="main" style={{ flex: 1, minHeight: 0 }}>{mounted ? children : null}</View>
      {flow.notice ? <Notice tone="info">{flow.notice}</Notice> : null}
      {isPhone ? (
        <View role="navigation" aria-label="Primary" style={{ flexDirection: "row", paddingHorizontal: 8, paddingBottom: insets.bottom, backgroundColor: theme.colors.surface1, borderTopWidth: 1, borderColor: theme.colors.border }}>
          {nav}
        </View>
      ) : null}
    </View>
  )
}
