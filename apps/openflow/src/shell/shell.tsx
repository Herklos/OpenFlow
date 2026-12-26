import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Link, usePathname, type Href } from "expo-router"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme, useViewport } from "../../../openboard/src/theme"
import type { DomainsPayload } from "../../../../src/flow/web/contract.ts"
import type { KindsPayload } from "../../../../src/flow/web/contract.ts"
import { useFlow } from "../api/live.tsx"
import { useNotices } from "../api/use-notices.ts"
import { useResource } from "../api/use-resource.ts"
import { CreateDomain } from "../domain-edit/create-domain"
import { recordsKey } from "../model/stream.ts"
import { RunDialog } from "../forms/run-dialog"
import type { FormValues } from "../model/inputs.ts"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { Toast } from "../ui/toast"
import { domainHref } from "../views/model/screens.ts"
import { ShellContext, type ShellActions } from "./context.ts"
import { CreateFlow } from "./create-flow"
import { GoTo } from "./go-to"

const NAV: { href: Href & string; label: string; match: string[] }[] = [
  { href: "/", label: "Overview", match: ["/", "/flow", "/needs"] },
  { href: "/runs", label: "Runs", match: ["/runs", "/run"] },
  { href: "/domain", label: "Domains", match: ["/domain", "/packs"] },
  { href: "/records", label: "Records", match: ["/records", "/record"] },
]

/** The mark: a line with three stops and a branch leaving it. */
function Mark() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h16M9 8v5a3 3 0 0 0 3 3h7" />
      <circle cx="4" cy="8" r="2.6" fill="currentColor" stroke="none" />
      <circle cx="20" cy="8" r="2.6" fill="currentColor" stroke="none" />
      <circle cx="19" cy="16" r="2.6" fill="var(--plate)" strokeWidth="2" />
    </svg>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { scheme, setPreference } = useTheme()
  const { isPhone } = useViewport()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const flow = useFlow()
  useNotices()
  const [running, setRunning] = useState<{ flow: string; inputs?: FormValues }>()
  const [creating, setCreating] = useState(false)
  const [finding, setFinding] = useState(false)
  const [grouping, setGrouping] = useState(false)
  // Screens read the query string, which the static HTML cannot know: render them after hydration.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding((open) => !open) }
    }
    window.addEventListener("keydown", down)
    return () => window.removeEventListener("keydown", down)
  }, [])
  const actions = useMemo<ShellActions>(() => ({ run: (name, inputs) => setRunning({ flow: name, inputs }), create: () => setCreating(true), createDomain: () => setGrouping(true), goTo: () => setFinding(true) }), [])
  const domains = useResource<DomainsPayload>(flow.client, "/domains", `${flow.live.all}.${flow.live.flows}`).data?.domains ?? []
  const kinds = useResource<KindsPayload>(flow.client, "/kinds", `${recordsKey(flow.live)}.${flow.live.flows}`).data?.kinds ?? []
  const waiting = flow.asked + flow.suspended.length
  const mac = mounted && /Mac|iPhone|iPad/.test(navigator.userAgent)
  // One domain needs no list: its entry opens it.
  const only = domains.length === 1 ? domainHref(domains[0]!.name) : undefined
  const nav = NAV.filter((item) => (item.href !== "/domain" || domains.length) && (item.href !== "/records" || kinds.length)).map((item) => {
    const on = item.match.includes(pathname)
    const count = item.href === "/" ? waiting : 0
    return (
      <Link key={item.href} href={item.href === "/domain" && only ? only : item.href} className="of-nav-link" aria-current={on ? "page" : undefined}>
        <span>{item.label}</span>
        {count ? <><span className="of-count">{count}</span><span className="of-hidden"> waiting</span></> : null}
      </Link>
    )
  })
  return (
    <ShellContext.Provider value={actions}>
      <View testID="app-shell" style={{ flex: 1, minHeight: 0 }}>
        <title>OpenFlow</title>
        <header className="of-top" style={{ paddingTop: insets.top }}>
          <Link href="/" className="of-brand" aria-label="OpenFlow, flows">
            <Mark />
            <span>OpenFlow</span>
          </Link>
          {isPhone ? null : <nav aria-label="Primary" className="of-nav">{nav}</nav>}
          <span className="of-project" title={flow.info?.root}>{flow.info?.project ?? ""}</span>
          {isPhone ? null : (
            <button type="button" className="of-btn of-goto-open" onClick={actions.goTo} aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}>
              <span>Go to</span>
              <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
            </button>
          )}
          <Link href="/settings" className="of-btn quiet of-settings-open" aria-label="Settings" aria-current={pathname === "/settings" ? "page" : undefined}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" />
            </svg>
          </Link>
          <Button kind="quiet" label={`Switch to ${scheme === "dark" ? "light" : "dark"} theme`} title={`Switch to ${scheme === "dark" ? "light" : "dark"} theme`} onPress={() => setPreference(scheme === "dark" ? "light" : "dark")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {scheme === "dark" ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.900l1.5 1.5M17.600 17.600l1.5 1.5M4.900 19.100l1.5-1.5M17.600 6.400l1.5-1.5" /></> : <path d="M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500z" />}
            </svg>
          </Button>
        </header>
        {flow.live.connection === "denied" ? <Banner tone="failed">This page has no valid token. Open the address that openflow web printed.</Banner> : null}
        {flow.info && !flow.hostRunning ? <Banner tone="waiting">No host is running. Actions are queued and apply when one starts.</Banner> : null}
        {flow.info && !flow.info.write ? <Banner>Read-only: you can look, but starting, deciding and editing are turned off.</Banner> : null}
        {flow.live.connection === "polling" ? <Banner>Live updates are down. Checking every few seconds.</Banner> : null}
        <main className="of-main">{mounted ? children : null}</main>
        {isPhone ? (
          <nav aria-label="Primary" className="of-tabs" style={{ paddingBottom: insets.bottom }}>
            {nav}
            <button type="button" className="of-nav-link" onClick={actions.goTo}>Go to</button>
          </nav>
        ) : null}
      </View>
      <Toast>{flow.notice}</Toast>
      <RunDialog key={running?.flow} name={running?.flow ?? ""} given={running?.inputs} onClose={() => setRunning(undefined)} />
      <CreateFlow key={String(creating)} open={creating} onClose={() => setCreating(false)} />
      <CreateDomain key={`domain-${grouping}`} open={grouping} onClose={() => setGrouping(false)} />
      <GoTo open={finding} onClose={() => setFinding(false)} />
    </ShellContext.Provider>
  )
}
