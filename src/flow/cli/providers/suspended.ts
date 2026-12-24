// Suspended providers on the command line: what they hold up, the column in `providers`, and `providers resume`.
import { hostStatus } from "../../host/index.ts"
import { listRuns } from "../../run/index.ts"
import { list, resume, type Suspension } from "../../run/suspend/index.ts"
import { CliError, oneLine, type Context } from "../common.ts"

/** The top-level runs paused until `provider` is lifted. */
const waitingFor = (root: string, provider: string) =>
  listRuns(root).filter((r) => !r.parent && r.status === "paused" && r.pause?.reason === "provider" && r.pause.providers?.includes(provider))

const count = (n: number) => `${n} run${n === 1 ? "" : "s"}`

export const suspendedNote = (s: Suspension) => `suspended since ${s.since.slice(0, 16).replace("T", " ")} UTC: ${oneLine(s.message, 200)}`

/** One question per provider that holds runs up, for `openflow needs`. */
export function suspendedNeeds(root: string): string[] {
  return list(root).flatMap((s) => {
    const runs = waitingFor(root, s.provider)
    if (!runs.length) return []
    return [
      `provider ${s.provider} is suspended and ${count(runs.length)} wait: ${runs.slice(0, 5).map((r) => r.id).join(" ")}`,
      `  ${oneLine(s.message, 500)}`,
      `  > openflow providers resume ${s.provider}   # after you signed in or topped up the account`,
    ]
  })
}

export function resumeProvider(context: Context, root: string, id: string | undefined): number {
  const suspended = list(root).map((s) => s.provider)
  if (!id || !suspended.includes(id)) {
    throw new CliError(suspended.length ? `${id ? `${id} is not suspended` : "name the provider"}: suspended now: ${suspended.join(", ")}` : "no provider is suspended")
  }
  const waiting = waitingFor(root, id)
  resume(root, id)
  context.out(`${id} is in use again`)
  if (waiting.length) {
    context.out(hostStatus(root).running
      ? `the host lets ${count(waiting.length)} go on`
      : `no host is running: \`openflow up\`, or \`openflow resume ${waiting[0]!.id}\`, lets ${count(waiting.length)} go on`)
  }
  return 0
}
