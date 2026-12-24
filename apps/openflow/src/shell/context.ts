import { createContext, useContext } from "react"

/** Things any screen may ask the shell to open. */
export type ShellActions = { run: (flow: string) => void; create: () => void; goTo: () => void }

export const ShellContext = createContext<ShellActions>({ run: () => {}, create: () => {}, goTo: () => {} })
export const useShell = (): ShellActions => useContext(ShellContext)
