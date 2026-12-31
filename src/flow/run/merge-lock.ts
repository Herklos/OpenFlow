// The lock that merge.sh and the flow maker put into a repository: a link that names its holder, `<run>.<node>`. Only the
// same step takes back one that a stop left behind. A step that was ended from outside cannot clean up after itself, in a
// sandbox above all, and a run that is over never comes back for its lock: it is taken away here, for this host alone knows both.
import { execFileSync } from "node:child_process"
import { readlinkSync, rmSync } from "node:fs"
import { resolve } from "node:path"

/** Call it only when the run is over and nothing of it is at work: one that goes on needs its lock to end what it began. */
export function freeMergeLock(dir: string, run: string): void {
  try {
    const common = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
    const lock = resolve(dir, common, "openflow-merge.lock")
    if (readlinkSync(lock).startsWith(`${run}.`)) rmSync(lock, { force: true })
  } catch { /* no repository, or no such lock */ }
}
