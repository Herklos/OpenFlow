// The private network a phone comes through: Tailscale, whose Serve gives the door an HTTPS address that only this network reaches.
import { spawnSync } from "node:child_process"

export const HTTPS_PORT = 8443
const BINARIES = ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]

export type Exec = (args: string[]) => { ok: boolean; out: string; missing?: boolean }

const command = (stdin: "inherit" | "ignore", timeout: number): Exec => (args) => {
  for (const bin of BINARIES) {
    const done = spawnSync(bin, args, { encoding: "utf8", timeout, stdio: [stdin, "pipe", "pipe"], env: { ...process.env, TAILSCALE_BE_CLI: "1" } })
    if ((done.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") continue
    return { ok: done.status === 0, out: `${done.stdout ?? ""}${done.status === 0 ? "" : done.stderr ?? ""}` }
  }
  return { ok: false, out: "", missing: true }
}
/** At the desk: a first `serve` may ask on the terminal to allow HTTPS. */
export const tailscale = command("inherit", 120_000)
/** In the host, which must not stand still for long. */
export const tailscaleQuick = command("ignore", 10_000)

export class NetworkError extends Error {}

const json = (run: Exec, args: string[]): any => {
  const { ok, out, missing } = run(args)
  if (missing) throw new NetworkError("Tailscale is not installed: get it on this computer and on the phone (https://tailscale.com/download), and sign in to both")
  if (!ok) throw new NetworkError(`tailscale ${args.join(" ")} failed: ${out.trim() || "no reason given"}`)
  try { return JSON.parse(out) } catch { throw new NetworkError(`tailscale ${args.join(" ")} gave an answer that cannot be read`) }
}

export type Place = { host: string; login: string }

export function whereAmI(run: Exec): Place {
  const status = json(run, ["status", "--json"])
  if (status?.BackendState !== "Running") throw new NetworkError("Tailscale is not connected: open it and sign in")
  const name = String(status.Self?.DNSName ?? "").replace(/\.$/, "")
  const login = String(status.User?.[String(status.Self?.UserID)]?.LoginName ?? "")
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new NetworkError("this computer has no name on the network: turn on MagicDNS and HTTPS in the Tailscale admin console, under DNS")
  if (!login || login === "tagged-devices") throw new NetworkError("Tailscale does not say who is signed in on this computer: a tagged machine cannot be used")
  return { host: `${name}:${HTTPS_PORT}`, login }
}

const target = (port: number) => `http://127.0.0.1:${port}`

/** What answers at our address now, and whether the whole internet can reach it. */
function served(run: Exec, host: string): { proxy?: string; open: boolean } {
  const config = json(run, ["serve", "status", "--json"])
  const sessions = Object.values((config?.Foreground ?? {}) as Record<string, any>)
  if (sessions.some((one) => one?.Web?.[host] || one?.AllowFunnel?.[host])) return { proxy: "something else, in a terminal", open: sessions.some((one) => one?.AllowFunnel?.[host] === true) }
  const handlers = config?.Web?.[host]?.Handlers as Record<string, { Proxy?: string }> | undefined
  return { ...(handlers ? { proxy: handlers["/"]?.Proxy ?? "something else" } : {}), open: config?.AllowFunnel?.[host] === true }
}

/** `last`: a port of ours that a stopped host may have left there. */
export function openAddress(run: Exec, host: string, port: number, last = port): void {
  const before = served(run, host)
  if (before.open) throw new NetworkError(`${host} is open to the whole internet (Tailscale Funnel): turn that off first with tailscale funnel reset`)
  if (before.proxy !== undefined && before.proxy !== target(port) && before.proxy !== target(last)) throw new NetworkError(`${host} already serves ${before.proxy}: turn that off first with tailscale serve --https=${HTTPS_PORT} off`)
  const done = run(["serve", "--bg", `--https=${HTTPS_PORT}`, target(port)])
  if (!done.ok) throw new NetworkError(`tailscale serve failed: ${done.out.trim() || "no reason given"}`)
  if (served(run, host).proxy !== target(port)) throw new NetworkError("tailscale serve did not keep the address: see tailscale serve status")
}

/** Whose page the address gives. A page that is not ours could have a phone sign anything. */
export function whose(run: Exec, host: string, port: number): "ours" | "nobody" | "other" {
  const now = served(run, host)
  return now.open ? "other" : now.proxy === target(port) ? "ours" : now.proxy === undefined ? "nobody" : "other"
}

/** Leaves an address that is no longer ours alone. */
export function closeAddress(run: Exec, host: string, port: number): void {
  if (served(run, host).proxy !== target(port)) return
  const done = run(["serve", `--https=${HTTPS_PORT}`, "off"])
  if (!done.ok) throw new NetworkError(`tailscale serve off failed: ${done.out.trim() || "no reason given"}`)
}
