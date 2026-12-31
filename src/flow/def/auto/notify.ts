// The `notify` list of config.yaml.
import { minutesOf } from "../../ops/quiet.ts"
import type { Json, Notify, NotifyOn } from "../../types.ts"
import { at, knownKeys, type Problems, Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"

const EVENTS: readonly NotifyOn[] = ["needs", "failed", "succeeded", "paused", "digest", "limit_near", "restarted"]
/** What an entry without `on` hears. */
const DEFAULT_ON: NotifyOn[] = ["needs", "failed", "paused", "limit_near"]

function target(problems: Problems, path: string, value: Json): Notify | undefined {
  if (!isObject(value)) return void problems.error(path, "must be a map")
  knownKeys(problems, path, value, ["on", "flows", "command", "url", "secret_env", "at"])
  const reader = new Reader(problems, path, value)
  const on = reader.get("on") === undefined ? DEFAULT_ON : (reader.strings("on") as NotifyOn[] | undefined)
  if (!on?.length || on.some((event) => !EVENTS.includes(event))) return void problems.error(at(path, "on"), `must be a list of ${EVENTS.join(", ")}`)
  const flows = reader.strings("flows")
  const time = reader.string("at")
  if (on.includes("digest") && minutesOf(time ?? "") === undefined) problems.error(at(path, "at"), 'a digest needs the time of day it goes out, such as "08:00"')
  else if (!on.includes("digest") && time !== undefined) problems.error(at(path, "at"), "goes with `on: [digest]`")
  const common = { on, ...(flows ? { flows } : {}), ...(time !== undefined ? { at: time } : {}) }
  const command = reader.strings("command")
  const url = reader.string("url")
  const secret = reader.string("secret_env")
  if ((reader.get("command") === undefined) === (reader.get("url") === undefined)) return void problems.error(path, "needs exactly one of `command` and `url`")
  if (command !== undefined) {
    if (!command[0]) return void problems.error(at(path, "command"), "must be a non-empty list of strings")
    if (secret !== undefined) problems.error(at(path, "secret_env"), "goes with `url`")
    return { ...common, command }
  }
  if (url === undefined) return
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return void problems.error(at(path, "url"), "must be an http or https address")
  if (secret === undefined) return { ...common, url }
  if (!process.env[secret]) problems.warn(at(path, "secret_env"), `the environment variable ${secret} is not set: nothing is sent to this address until it is`)
  return { ...common, url, secret_env: secret }
}

export function notifyTargets(problems: Problems, raw: Json | undefined): Notify[] | undefined {
  if (raw === undefined) return
  if (!Array.isArray(raw)) return void problems.error("notify", "must be a list")
  return raw.flatMap((item, i) => target(problems, `notify.${i}`, item) ?? [])
}
