import { createContext, useContext } from "react"
import type { FormValues } from "../model/inputs.ts"

/** Things any screen may ask the shell to open. */
export type ShellActions = {
  /** `inputs` fill the form, and the person can still change them. */
  run: (flow: string, inputs?: FormValues) => void
  create: () => void
  createDomain: () => void
  goTo: () => void
}

export const ShellContext = createContext<ShellActions>({ run: () => {}, create: () => {}, createDomain: () => {}, goTo: () => {} })
export const useShell = (): ShellActions => useContext(ShellContext)
