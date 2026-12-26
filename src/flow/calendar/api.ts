// GET and POST /api/flow/domains/:name/calendar: whether the calendar address is on, and a new key for it. The key
// is kept only as a hash, so the address with it is given once, when the key is made. One key opens every domain.
import { loadDomains } from "../def/domain/load.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import type { CalendarAddressPayload } from "../web/contract.ts"
import { HttpError, ok, type Reply } from "../web/http.ts"
import { keyMade, makeKey } from "./key.ts"

export function calendarAddress(root: string, name: string, make: boolean): Reply {
  const domains = loadDomains(root, loadFlows(root, loadConfig(root).config))
  if (!domains.some((one) => one.def?.name === name)) throw new HttpError(404, "unknown_domain", "No such domain.")
  const key = make ? makeKey(root) : undefined
  const made = keyMade(root) ?? null
  const address = made === null ? null : `/calendar/${encodeURIComponent(name)}.ics${key === undefined ? "" : `?key=${key}`}`
  return ok({ made, address } satisfies CalendarAddressPayload)
}
