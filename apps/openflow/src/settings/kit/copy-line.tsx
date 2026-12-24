import { useEffect, useRef, useState } from "react"
import { Button } from "../../ui/button"

/** Text to take elsewhere (a command, a variable name, a piece of YAML) with a button that copies it. */
export function CopyLine({ text, label, block }: { text: string; label: string; block?: boolean }) {
  const [said, setSaid] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    let next = "Copied"
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      next = "Could not copy. Select the text and copy it."
    }
    setSaid(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaid(""), 4000)
  }
  return (
    <div className={`of-copy${block ? " block" : ""}`}>
      <div className="line">
        <code tabIndex={0} aria-label={label}>{text}</code>
        <Button small label={`Copy ${label}`} onPress={copy}>Copy</Button>
      </div>
      <span className="said" role="status">{said}</span>
    </div>
  )
}
