// What a page without a valid key shows in place of its screen: how to get one, and where to put it.
import { useState } from "react"
import { hadToken, keepToken, keyIn } from "../api/token.ts"
import { Button } from "../ui/button"
import { Field, Input } from "../ui/field"

export function SignIn() {
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const enter = () => {
    const key = keyIn(text)
    if (!key) return setError("Paste the key, or the whole address it came in.")
    keepToken(key)
    window.location.reload()
  }
  return (
    <section className="of-sign-in" aria-labelledby="h-sign-in">
      <h1 id="h-sign-in">Sign in</h1>
      {hadToken() ? <p className="of-banner failed" role="alert"><span>The key in this browser is wrong, or a newer one has replaced it.</span></p> : null}
      <Field label="Your key" hint="Kept in this browser until you sign out, under Settings." error={error}>
        <Input secret mono value={text} onChange={(next) => { setText(next); setError("") }} onEnter={enter} />
      </Field>
      <Button kind="primary" onPress={enter}>Sign in</Button>
      <p className="of-settings-note">Whoever runs OpenFlow finds a key in the address that <code>openflow up</code> printed. Everybody else asks them for one of their own, which <code>openflow people key</code> makes.</p>
    </section>
  )
}
