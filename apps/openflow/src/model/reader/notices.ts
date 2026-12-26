// What a notification of the browser says. It shows on a locked screen, so it names flows and steps only: no
// question, no input and no title of a run.
import type { NeedItem } from "../../../../../src/flow/web/contract.ts"
import { isMine, namesOf } from "./me.ts"
import { nodeTitle } from "../node-text.ts"

export const noticeKey = (n: NeedItem): string => `${n.run}/${n.node}/${n.index ?? ""}/${n.request.since}`

/** Requests that began to wait since `known`, without the ones that name somebody else. */
export const fresh = (known: ReadonlySet<string>, needs: NeedItem[], me: string): NeedItem[] =>
  needs.filter((n) => !known.has(noticeKey(n)) && (!namesOf(me).length || !n.request.assignee || isMine(n.request.assignee, me)))

export type Notice = { title: string; body: string; href: string }

export function noticeOf(needs: NeedItem[], titles: Record<string, string | undefined>): Notice {
  const name = (n: NeedItem) => titles[n.flow] ?? n.flow
  const [first] = needs
  if (first && needs.every((n) => n.run === first.run && n.node === first.node)) {
    const step = nodeTitle({ id: first.node, title: first.node_title })
    return { title: name(first), body: needs.length > 1 ? `${needs.length} questions wait for you at “${step}”.` : `“${step}” waits for you.`, href: `/run?id=${encodeURIComponent(first.run)}&node=${encodeURIComponent(first.node)}` }
  }
  const flows = [...new Set(needs.map(name))]
  return { title: `${needs.length} requests wait for you`, body: flows.length > 3 ? `${flows.slice(0, 3).join(", ")} and ${flows.length - 3} more` : flows.join(", "), href: "/needs" }
}
