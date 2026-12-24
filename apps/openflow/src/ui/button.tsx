import type { ReactNode } from "react"

export type ButtonProps = {
  children?: ReactNode
  onPress?: () => void
  kind?: "primary" | "default" | "quiet" | "danger"
  small?: boolean
  disabled?: boolean
  busy?: boolean
  title?: string
  label?: string
  pressed?: boolean
  testID?: string
}

export function Button({ children, onPress, kind = "default", small, disabled, busy, title, label, pressed, testID }: ButtonProps) {
  return (
    <button
      type="button"
      className={`of-btn ${kind}${small ? " small" : ""}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      aria-label={label}
      title={title}
      data-testid={testID}
      onClick={onPress}
    >
      {children}
    </button>
  )
}
