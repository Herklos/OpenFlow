// `keep_awake: true`: while a run works, the computer does not fall asleep by itself. A closed lid still puts it to sleep.
import { spawn, type ChildProcess } from "node:child_process"

/** Both end by themselves when the host is gone. */
export function awakeCommand(platform: string, pid: number): string[] | undefined {
  if (platform === "darwin") return ["/usr/bin/caffeinate", "-i", "-w", String(pid)]
  if (platform === "linux") return ["systemd-inhibit", "--what=idle:sleep", "--who=openflow", "--why=a run is at work", "--mode=block", "tail", `--pid=${pid}`, "-f", "/dev/null"]
}

export function createAwake(log: (line: string) => void, command = awakeCommand(process.platform, process.pid)) {
  let child: ChildProcess | undefined
  let useless = false
  const stop = () => {
    const running = child
    child = undefined
    if (running?.pid) try { process.kill(-running.pid, "SIGTERM") } catch { /* it ended */ }
  }
  return {
    /** `working`: an agent, a script or a call is running. A run that waits for a person may wait for days. */
    tick(working: boolean) {
      if (!working || useless) return stop()
      if (child) return
      if (!command) {
        useless = true
        return log(`keep_awake: there is no way to do this on ${process.platform}`)
      }
      const started = child = spawn(command[0]!, command.slice(1), { detached: true, stdio: "ignore" })
      started.unref()
      const failed = (why: string) => {
        if (child !== started) return
        child = undefined
        useless = true
        log(`keep_awake: ${command[0]} ${why}, so the computer may fall asleep`)
      }
      started.on("error", (e) => failed(`could not be run (${(e as NodeJS.ErrnoException).code})`))
      started.on("exit", (code, signal) => failed(`ended with ${code ?? signal}`))
    },
    stop,
  }
}
