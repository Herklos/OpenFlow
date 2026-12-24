import { createContext, useContext } from "react"

/** Things any screen may ask the shell to open. */
export type ShellActions = { run: (flow: string) => void; create: () => void; createDomain: () => void; goTo: () => void }

export const ShellContext = createContext<ShellActions>({ run: () => {}, create: () => {}, createDomain: () => {}, goTo: () => {} })
export const useShell = (): ShellActions => useContext(ShellContext)
