import type { ChildProcess } from "node:child_process"

export function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid) {
    try { process.kill(-child.pid, signal); return } catch { /* not a group leader or already gone */ }
  }
  try { child.kill(signal) } catch { /* already gone */ }
}

const groupAlive = (child: ChildProcess): boolean => {
  if (!child.pid) return false
  try { process.kill(-child.pid, 0); return true } catch { return false }
}

/** SIGTERM to the process group, SIGKILL after the grace period. Resolves when the group is gone or killed. */
export function stopGroup(child: ChildProcess, graceMs = 5000): Promise<void> {
  return new Promise((resolve) => {
    if (!groupAlive(child)) return resolve()
    killGroup(child, "SIGTERM")
    const end = Date.now() + graceMs
    const timer = setInterval(() => {
      if (groupAlive(child) && Date.now() < end) return
      clearInterval(timer)
      killGroup(child, "SIGKILL")
      resolve()
    }, 50)
  })
}
