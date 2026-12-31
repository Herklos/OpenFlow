// What a stop of the host left, for `needs` and `status`.
import { restartWords } from "../../down/words.ts"
import { afterStop } from "../../down/listed.ts"
import { oneLine } from "../common.ts"

const local = (at: string) => new Date(at).toLocaleString("sv-SE").slice(0, 16)

export function stopNeeds(root: string): string[] {
  const { damaged = [], lost = [] } = afterStop(root)
  return [
    ...damaged.map((one) => `${one.run}${one.flow ? ` of ${oneLine(one.flow, 80)}` : ""} is not carried on: its journal is damaged (${oneLine(one.why, 200)})\n  > openflow repair ${one.run}`),
    ...lost.map((one) => `.flows/state/${one.file} could not be read on ${local(one.at)} and was started anew: ${one.means}\n  seen it: openflow needs --leave ${one.file}`),
  ]
}

export const restartLine = (root: string): string | undefined => {
  const { restart } = afterStop(root)
  return restart && `last stop: ${restartWords(restart, local)}`
}
