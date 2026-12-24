/** A thin bar of how much of a limit is used. It is a drawing only: the words beside it say the same. */
export function Meter({ share, full }: { share: number; full?: boolean }) {
  return (
    <span className={`of-meter${full ? " full" : ""}`} aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
    </span>
  )
}
