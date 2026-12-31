// A stop in one sentence, for the log, the command line and the page.
import type { Restart } from "../web/contract.ts"

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function restartWords({ from, to, how, cut, missed }: Restart, when: (at: string) => string = (at) => at.slice(0, 16).replace("T", " ")): string {
  const said = { cut: "OpenFlow was cut off", stopped: "OpenFlow was stopped", slept: "the computer slept" }[how]
  const asks = cut.filter((one) => one.asks).length
  const times = missed.reduce((sum, one) => sum + one.times, 0)
  const names = missed.slice(0, 3).map((one) => one.flow).join(", ")
  const parts = [
    cut.length ? `${count(cut.length, "step")} cut${asks ? `, ${asks} of them with a question for you` : ", started again"}` : "",
    times ? `${count(times, "scheduled start")} missed (${names}${missed.length > 3 ? " and more" : ""}), each flow starts once` : "",
  ].filter(Boolean)
  return `${said} from ${when(from)} to ${when(to)}: ${parts.join("; ") || "no step was cut and no start missed"}`
}
