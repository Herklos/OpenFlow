/** A short message about what just happened, floating above the page. */
export function Toast({ children }: { children: string }) {
  return (
    <div className="of-toast-place" role="status" aria-live="polite">
      {children ? <div className="of-toast">{children}</div> : null}
    </div>
  )
}
