// The time an expression sees travels with its scope, under a key no expression can read.
export const CLOCK: unique symbol = Symbol("openflow.clock")

export function clockOf(scope: object): Date {
  const given = (scope as { [CLOCK]?: string })[CLOCK]
  return given === undefined ? new Date() : new Date(given)
}

export const atTime = <T extends object>(scope: T, time: string): T => ({ ...scope, [CLOCK]: time })
