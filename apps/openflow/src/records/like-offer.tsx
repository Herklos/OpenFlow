// Records that are about the same person as what is typed: offered to be linked, or named before a second one is made.
import { useRef } from "react"
import { query } from "../api/client.ts"
import type { LikePayload } from "../../../../src/flow/records/merge/types.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { Button } from "../ui/button"
import { TextLink } from "../ui/text"
import { useDebounced } from "./link-picker"
import { sameText } from "./merge/model.ts"
import { known, type Who } from "./model/like.ts"
import { kindWord, recordHref } from "./model/records.ts"
import "../styles/records/like.css"

const FIRST = 3

/** `onPick` links the one found. Without it, the record being typed may be that one, and the way to it is given. */
export function LikeOffer({ kind, who, onPick }: { kind: string; who: Who; onPick?: (id: string, title: string) => void }) {
  const { client } = useFlow()
  const asked = useDebounced(known(who) ? query({ kind, ...who }) : "", 400)
  // Nothing found and a failed look-up are the same to the person: the form works without it.
  const found = useResource<LikePayload>(client, asked ? `/records/like${asked}` : null, "").data?.matches ?? []
  const word = kindWord(kind)
  const root = useRef<HTMLDivElement>(null)
  const use = (id: string, title: string) => {
    // The offer goes away with the press: focus moves to what was picked.
    const field = root.current?.closest(".of-field")
    onPick!(id, title)
    setTimeout(() => field?.querySelector<HTMLElement>(".chosen button")?.focus(), 0)
  }
  return (
    <div role="status" ref={root}>
      {found.length ? (
        <div className="of-like">
          <p>{onPick ? `Already a ${word}:` : `Before you add another, there may already be this ${word}:`}</p>
          <ul>
            {found.slice(0, FIRST).map(({ id, title, same }) => (
              <li key={id}>
                <span><TextLink href={recordHref(id)} newTab>{title || id}</TextLink> <span className="same">{sameText(same)}</span></span>
                {onPick ? <Button small label={`Use ${title || id}`} onPress={() => use(id, title)}>Use</Button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
