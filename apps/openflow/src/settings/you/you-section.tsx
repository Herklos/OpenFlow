// Who reads the page, and whether the browser tells them. Kept in this browser: it is not a sign-in.
import { useState } from "react"
import { useFlow } from "../../api/live.tsx"
import { ME, useLocal, writeLocal } from "../../api/use-local.ts"
import { canNotify, NOTICES } from "../../api/use-notices.ts"
import { isMine, namesOf } from "../../model/reader/me.ts"
import { plural } from "../../model/format.ts"
import { signOut } from "../../api/token.ts"
import { Button } from "../../ui/button"
import { Field, Input, Switch } from "../../ui/field"
import { Text } from "../../ui/text"

function Name() {
  const me = useLocal(ME)
  const [text, setText] = useState(me)
  const { needs } = useFlow()
  const mine = needs.filter((n) => isMine(n.request.assignee, text)).length
  return (
    <section className="of-settings-group" aria-labelledby="h-me">
      <h2 id="h-me">I am</h2>
      <p className="of-settings-note">Requests and records in your name come first, and lists get a “Mine” button. Nothing is hidden.</p>
      <Field label="Your name" hint="As it is written in requests and records. Add a team after a comma, such as: Kim, finance">
        <Input value={text} onChange={(next) => { setText(next); writeLocal(ME, next.trim()) }} />
      </Field>
      {namesOf(text).length ? <Text size={13} tone="ink2">{mine ? `${plural(mine, "request")} ${mine === 1 ? "waits" : "wait"} for you by name.` : "No request names you right now."}</Text> : null}
    </section>
  )
}

function Notices() {
  const wanted = useLocal(NOTICES) === "on"
  const [refused, setRefused] = useState(canNotify() && Notification.permission === "denied")
  const on = wanted && !refused && canNotify() && Notification.permission === "granted"
  const change = async (next: boolean) => {
    if (!next) return writeLocal(NOTICES, "")
    const answer = await Notification.requestPermission()
    setRefused(answer === "denied")
    if (answer === "granted") writeLocal(NOTICES, "on")
  }
  return (
    <section className="of-settings-group" aria-labelledby="h-browser">
      <h2 id="h-browser">Notifications in this browser</h2>
      <p className="of-settings-note">When something starts to wait for a person and this page is open but not in front. They name the flow and the step, never the question.</p>
      <Switch label="Tell me when something waits" checked={on} disabled={!canNotify() || refused} onChange={(next) => void change(next)} />
      {!canNotify() ? <Text size={13} tone="ink2">This browser has no notifications.</Text> : null}
      {refused ? <Text size={13} tone="ink2">This browser blocks them for this page. Allow notifications in its site settings, then reload.</Text> : null}
    </section>
  )
}

/** The people of the config. They are written there, and their keys made on the command line. */
function People() {
  const { info } = useFlow()
  const people = Object.entries(info?.people ?? {})
  const id = info?.me?.id
  return (
    <section className="of-settings-group" aria-labelledby="h-people">
      <h2 id="h-people">{id ? `You are ${info?.people?.[id]?.name ?? id}` : "People"}</h2>
      <p className="of-settings-note">{id ? "Questions for you or your groups come first, and what you answer is kept in your name." : "This page was opened by whoever runs OpenFlow, and not as one of these people. To answer in your name, add your login to .flows/config.yaml, or open the address that openflow people key gives."}</p>
      <ul className="of-people">
        {people.map(([one, person]) => <li key={one}><span>{person.name ?? one}</span><span className="mono">{one}</span><span>{person.groups.join(", ")}</span></li>)}
      </ul>
    </section>
  )
}

export function YouSection() {
  const { info } = useFlow()
  return (
    <>
      {info?.people ? <People /> : <><div className="of-settings-intro"><p>Kept in this browser, for this page only. It is not a sign-in.</p></div><Name /></>}
      <Notices />
      <section className="of-settings-group" aria-labelledby="h-out">
        <h2 id="h-out">Sign out</h2>
        <p className="of-settings-note">This browser forgets the key, in all its tabs. Whoever uses it next needs one of their own. The key itself stays valid.</p>
        <Button onPress={signOut}>Sign out</Button>
      </section>
    </>
  )
}
