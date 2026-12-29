// The private network a phone comes through: Tailscale, whose Serve gives the door an HTTPS address that only this network reaches.
import { execFile, spawnSync } from "node:child_process"

export const HTTPS_PORT = 8443
const BINARIES = ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]

export type Ran = { ok: boolean; out: string; missing?: boolean }
export type Exec = (args: string[]) => Ran | Promise<Ran>

const env = () => ({ ...process.env, TAILSCALE_BE_CLI: "1" })
const absent = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT"

/** At the desk: a first `serve` may ask on the terminal to allow HTTPS. */
export const tailscale: Exec = (args) => {
  for (const bin of BINARIES) {
    const done = spawnSync(bin, args, { encoding: "utf8", timeout: 120_000, stdio: ["inherit", "pipe", "pipe"], env: env() })
    if (absent(done.error)) continue
    return { ok: done.status === 0, out: `${done.stdout ?? ""}${done.status === 0 ? "" : done.stderr ?? ""}` }
  }
  return { ok: false, out: "", missing: true }
}

/** In the host, whose runs go on meanwhile. */
export const tailscaleQuick: Exec = async (args) => {
  for (const bin of BINARIES) {
    const done = await new Promise<Ran | undefined>((resolve) => {
      execFile(bin, args, { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", env: env() }, (error, out, err) =>
        resolve(absent(error) ? undefined : { ok: !error, out: error ? `${out}${err}`.trim() || (error.killed ? "it did not answer" : error.message) : out })).stdin?.end()
    })
    if (done) return done
  }
  return { ok: false, out: "", missing: true }
}

export class NetworkError extends Error {}

async function json(run: Exec, args: string[]): Promise<any> {
  const { ok, out, missing } = await run(args)
  if (missing) throw new NetworkError("Tailscale is not installed: get it on this computer and on the phone (https://tailscale.com/download), and sign in to both")
  if (!ok) throw new NetworkError(`tailscale ${args.join(" ")} failed: ${out.trim() || "no reason given"}`)
  try { return JSON.parse(out) } catch { throw new NetworkError(`tailscale ${args.join(" ")} gave an answer that cannot be read`) }
}

export type Place = { host: string; login: string }

export async function whereAmI(run: Exec): Promise<Place> {
  const status = await json(run, ["status", "--json"])
  if (status?.BackendState !== "Running") throw new NetworkError("Tailscale is not connected: open it and sign in")
  const name = String(status.Self?.DNSName ?? "").replace(/\.$/, "")
  const login = String(status.User?.[String(status.Self?.UserID)]?.LoginName ?? "")
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new NetworkError("this computer has no name on the network: turn on MagicDNS and HTTPS in the Tailscale admin console, under DNS")
  if (!login || login === "tagged-devices") throw new NetworkError("Tailscale does not say who is signed in on this computer: a tagged machine cannot be used")
  return { host: `${name}:${HTTPS_PORT}`, login }
}

const target = (port: number) => `http://127.0.0.1:${port}`

/** What answers at our address now: a port of this computer and nothing beside it, nothing at all, or something else. */
async function served(run: Exec, host: string): Promise<{ port?: number; other?: string; open?: boolean }> {
  const config = await json(run, ["serve", "status", "--json"])
  const all = [config, ...Object.values((config?.Foreground ?? {}) as Record<string, any>)]
  if (all.some((one) => one?.AllowFunnel?.[host])) return { other: "the whole internet", open: true }
  if (all.slice(1).some((one) => one?.Web?.[host] || one?.TCP?.[HTTPS_PORT])) return { other: "something else, in a terminal" }
  const tcp = config?.TCP?.[HTTPS_PORT]
  if (tcp && !tcp.HTTPS) return { other: String(tcp.TCPForward ?? "something else") }
  const handlers = Object.entries((config?.Web?.[host]?.Handlers ?? {}) as Record<string, Record<string, unknown>>)
  if (!handlers.length) return {}
  // One path more would be a page of somebody else at our address.
  const [path, to] = handlers[0]!
  const port = Object.keys(to).length === 1 && /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(String(to.Proxy))?.[1]
  if (handlers.length > 1 || path !== "/" || !port) return { other: handlers.map(([at, one]) => `${at} from ${Object.values(one).join(", ")}`).join("; ") }
  return { port: Number(port) }
}

/** `known`: ports of ours that a stopped host may have left there. */
export async function openAddress(run: Exec, host: string, port: number, known: number[] = []): Promise<void> {
  const before = await served(run, host)
  if (before.open) throw new NetworkError(`${host} is open to the whole internet (Tailscale Funnel): turn that off first with tailscale funnel reset`)
  if (before.other !== undefined || (before.port !== undefined && before.port !== port && !known.includes(before.port))) {
    throw new NetworkError(`${host} already serves ${before.other ?? target(before.port!)}. If another OpenFlow project holds it, run openflow phone off there: one project at a time can be reached from a phone. Else see tailscale serve status`)
  }
  const done = await run(["serve", "--bg", `--https=${HTTPS_PORT}`, target(port)])
  if (!done.ok) throw new NetworkError(`tailscale serve failed: ${done.out.trim() || "no reason given"}`)
  if ((await served(run, host)).port !== port) throw new NetworkError("tailscale serve did not keep the address: see tailscale serve status")
}

/** Whose page the address gives. A page that is not ours could have a phone sign anything. */
export async function whose(run: Exec, host: string, port: number): Promise<"ours" | "nobody" | "other"> {
  const now = await served(run, host)
  return now.port === port ? "ours" : now.port === undefined && now.other === undefined ? "nobody" : "other"
}

/** Returns once the address leads to none of `ports`. Leaves one that is not ours alone. */
export async function closeAddress(run: Exec, host: string, ports: number[]): Promise<void> {
  const config = await json(run, ["serve", "status", "--json"])
  const leads = (one: any) => ports.some((port) => one?.Web?.[host]?.Handlers?.["/"]?.Proxy === target(port))
  if (!leads(config)) return
  const done = await run(["serve", `--https=${HTTPS_PORT}`, "off"])
  if (!done.ok) throw new NetworkError(`tailscale serve off failed: ${done.out.trim() || "no reason given"}`)
  if (leads(await json(run, ["serve", "status", "--json"]))) throw new NetworkError("tailscale serve did not close the address: see tailscale serve status")
}
