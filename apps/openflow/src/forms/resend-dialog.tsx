// A retry that would send a web request or a tool call again asks first: the engine cannot know what the service did.
import type { Asked, useGesture } from "../api/use-gesture.ts"
import { plural } from "../model/format.ts"
import { Button } from "../ui/button"
import { Dialog } from "../ui/dialog"
import { Row } from "../ui/row"
import { Text } from "../ui/text"

const SHOWN = 8

function Writes({ writes }: { writes: Asked["writes"] }) {
  return (
    <ul className="of-resend">
      {writes.slice(0, SHOWN).map((w) => (
        <li key={`${w.run}/${w.node}/${w.index ?? ""}`}><span>{w.node}{w.index === undefined ? "" : `, item ${w.index + 1}`}</span><code>{w.request}</code></li>
      ))}
      {writes.length > SHOWN ? <li>And {writes.length - SHOWN} more</li> : null}
    </ul>
  )
}

export function ResendDialog({ gesture }: { gesture: ReturnType<typeof useGesture> }) {
  const { asked, unask, send, busy } = gesture
  const again = () => {
    if (!asked) return
    void send({ ...asked.gesture, resend: true }, asked.done).then(unask)
  }
  return (
    <Dialog open={Boolean(asked)} onClose={unask} title="Send this again?" focusSelector="[data-testid=keep-sent]">
      <Text size={15}>This run already sent {plural(asked?.writes.length ?? 0, "request")} that the retry would send a second time. Check what the service did with {asked?.writes.length === 1 ? "it" : "them"} first.</Text>
      <Writes writes={asked?.writes ?? []} />
      <Row gap={8} wrap>
        <Button testID="keep-sent" onPress={unask}>Do not retry</Button>
        <Button kind="danger" busy={busy === "retry"} onPress={again}>Send again</Button>
      </Row>
    </Dialog>
  )
}
