import type { RecordTrigger } from "../../types.ts"

export const recordWords = ({ kind, on, when }: Pick<RecordTrigger, "kind" | "when"> & { on?: RecordTrigger["on"] }): string => {
  const how = on ?? (when === undefined ? "created" : "becomes")
  const said = when === undefined ? "" : how === "becomes" ? ` ${when}` : `, when ${when}`
  return how === "becomes" ? `once a ${kind} has${said}` : `for each ${kind} ${how}${said}`
}
