// Why something that is due has not started yet.
import { elapsed } from "../../model/format.ts"
import { Text, TextLink } from "../../ui/text"
import type { Awaits, Held } from "../../../../../src/flow/types.ts"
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

/** What a step waits for outside, and by when it goes on without it. */
export function Awaited({ awaits, now }: { awaits: Awaits; now: number }) {
  return (
    <div className="of-stack" style={{ gap: 4 }}>
      <Text size={13}>{`It waits for ${awaits.what}, for ${elapsed(awaits.since, undefined, now)} so far.${awaits.until ? ` On ${new Date(awaits.until).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} it goes on without it.` : ""}`}</Text>
      {awaits.problem ? <Text size={13} tone="ink2">{`It cannot look for it now: ${awaits.problem}`}</Text> : null}
    </div>
  )
}
