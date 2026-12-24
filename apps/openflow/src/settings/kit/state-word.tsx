import { StatusMark } from "../../ui/status"

/** A state as a mark and a word, never a colour alone. */
export function StateWord({ mark, word }: { mark: string; word: string }) {
  return (
    <span className={`of-state st-${mark}`}>
      <StatusMark status={mark} />
      <span>{word}</span>
    </span>
  )
}
