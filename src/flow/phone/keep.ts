// The door and the notifications for as long as `openflow up` runs. Off, it only looks at one small file.
import { loadConfig } from "../def/index.ts"
import { isQuiet } from "../ops/quiet.ts"
import { createDoor } from "./door.ts"
import type { Exec } from "./network.ts"
import { createTeller } from "./push.ts"

const EVERY_MS = 2000

/** Resolves once the door is open: no run may go on before, since a script could wait on an address that a stopped host left. */
export async function keepDoor(root: string, log: (line: string) => void, exec?: Exec, everyMs = EVERY_MS): Promise<{ close(): Promise<void> }> {
  const door = createDoor({ root, log, exec })
  const teller = createTeller({ root, log, quiet: () => isQuiet(loadConfig(root).config.quiet, new Date()) })
  let closed = false
  let said = ""
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = async (): Promise<void> => {
    try {
      await door.tick()
      await teller.tick()
      said = ""
    } catch (e) {
      const { message } = e as Error
      if (message !== said) log(`phone: ${message}`)
      said = message
    }
    if (!closed) timer = setTimeout(() => { working = look() }, everyMs)
  }
  let working = look()
  await working
  return {
    async close() {
      closed = true
      clearTimeout(timer)
      await working
      await door.close()
    },
  }
}
