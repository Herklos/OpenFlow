import { spawnSync } from "node:child_process"

let own: string[] | undefined

/**
 * A /proc of its own for bubblewrap: without it the outer one stays, where a sandbox inside this one finds the wrong
 * processes, and root reads the environment of every program. Some containers refuse to mount one.
 */
export function procArgs(): string[] {
  own ??= spawnSync("bwrap", ["--dev-bind", "/", "/", "--unshare-pid", "--proc", "/proc", "--die-with-parent", "--", "/bin/sh", "-c", "exit 0"], { stdio: "ignore", timeout: 5000, killSignal: "SIGKILL" }).status === 0 ? ["--proc", "/proc"] : []
  return own
}
