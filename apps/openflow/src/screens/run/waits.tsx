// Why something that is due has not started yet.
import { elapsed } from "../../model/format.ts"
import { Text, TextLink } from "../../ui/text"
import type { Held } from "../../../../../src/flow/types.ts"
import { waitText } from "../model/waits.ts"

export function Waits({ wait, now, what }: { wait: Held | undefined; now: number; what?: "step" | "run" }) {
  const { say, href, link } = waitText(wait, what)
  return (
    <div className="of-stack" style={{ gap: 4 }}>
      <Text size={13}>{say}{wait ? ` Waiting for ${elapsed(wait.since, undefined, now)}.` : ""}</Text>
      {href ? <Text size={13}><TextLink href={href}>{link}</TextLink></Text> : null}
    </div>
  )
}
