import type { LiveAgent } from "@openboard/api"

/** What the runner knows that LiveAgent does not carry yet. All of it exists in StallBlocker or settings. */
export type TeamContext = {
  now: number
  runner: "on" | "paused"
  slots: { used: number; max: number; holders: { role: string; card: string }[] }
  sessions: { used: number; limit: number }
  suspended?: { role: string; causeKind: string; provider?: string; until?: string; cardId?: string; parked?: boolean }[]
  pausedRoles?: string[]
  nextCard?: Record<string, { id: string; title: string } | undefined>
}

export type SuspendCause = "quota" | "auth" | "model" | "repeated" | "other"
export type Presence =
  | { kind: "working"; leaseRatio: number; leaseLeftMs: number }
  | { kind: "lease_low"; leaseRatio: number; leaseLeftMs: number }
  | { kind: "lease_out" }
  | { kind: "waiting_slot"; holders: { role: string; card: string }[]; used: number; max: number }
  | { kind: "waiting_you" }
  | { kind: "suspended"; cause: SuspendCause; provider?: string; until?: string; parked: boolean }
  | { kind: "paused" }
  | { kind: "runner_paused" }
  | { kind: "daily_limit"; used: number; limit: number }
  | { kind: "ready" }

const LOW = 0.25
const causeOf = (kind: string): SuspendCause =>
  kind === "quota" ? "quota" : kind === "auth" ? "auth" : kind === "model_unavailable" || kind === "provider_error" ? "model" : kind === "repeated_failure" || kind === "idle" || kind === "no_progress" ? "repeated" : "other"

export function derivePresence(agent: LiveAgent, ctx: TeamContext): Presence {
  if (agent.state === "running") {
    const end = Date.parse(agent.lease?.expiresAt ?? ""), start = Date.parse(agent.startedAt ?? "")
    if (!Number.isFinite(end)) return { kind: "working", leaseRatio: 1, leaseLeftMs: 0 }
    const leaseLeftMs = end - ctx.now
    if (leaseLeftMs <= 0) return { kind: "lease_out" }
    const leaseRatio = Number.isFinite(start) && end > start ? Math.min(1, leaseLeftMs / (end - start)) : 1
    return { kind: leaseRatio < LOW ? "lease_low" : "working", leaseRatio, leaseLeftMs }
  }
  const stop = ctx.suspended?.find((row) => row.role === agent.role)
  if (stop) {
    return { kind: "suspended", cause: causeOf(stop.causeKind), parked: stop.parked === true, ...(stop.provider ? { provider: stop.provider } : {}), ...(stop.until ? { until: stop.until } : {}) }
  }
  if ((agent.why ?? "").startsWith("Waiting for you")) return { kind: "waiting_you" }
  if (ctx.pausedRoles?.includes(agent.role)) return { kind: "paused" }
  if (ctx.runner === "paused") return { kind: "runner_paused" }
  if (ctx.sessions.used >= ctx.sessions.limit) return { kind: "daily_limit", ...ctx.sessions }
  if (ctx.nextCard?.[agent.role] && ctx.slots.used >= ctx.slots.max) return { kind: "waiting_slot", ...ctx.slots }
  return { kind: "ready" }
}

export type PresenceTone = "ok" | "warn" | "danger" | "neutral"
export const presenceTone = (p: Presence): PresenceTone =>
  p.kind === "working" ? "ok" : p.kind === "lease_out" || (p.kind === "suspended" && p.cause === "auth") || (p.kind === "lease_low" && p.leaseRatio <= 0.1) ? "danger" : p.kind === "lease_low" || p.kind === "suspended" || p.kind === "waiting_you" ? "warn" : "neutral"

const ORDER: Record<Presence["kind"], number> = { lease_out: 0, lease_low: 1, suspended: 2, waiting_you: 3, working: 4, waiting_slot: 5, paused: 6, runner_paused: 7, daily_limit: 8, ready: 9 }
/** "Needs a hand" sort: problems first, then live work, then everyone else. */
export const byNeed = (a: Presence, b: Presence): number => ORDER[a.kind] - ORDER[b.kind]
