// `gist(text)`: what a message says without what differs each time, so that a repeat of an alert can be told. Words are
// matched one by one with patterns that can not backtrack far, and only the start of a text is read.
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
const DAY = "(?:[0-3]?\\d(?:st|nd|rd|th)?)"
const WEEKDAY = "(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|satur|sat|sun)(?:day)?,?\\s+)?"
const TIME = "(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:[.,]\\d+)?)?(?:\\s?(?:[ap]m|utc|gmt)(?![\\p{L}]))?(?:z|[+-]\\d\\d:?\\d\\d)?(?![\\p{L}\\p{N}]|:[\\p{L}\\p{N}:])"
/** A date or a UUID holds a `-` or a `/`, so it is no part of an address and may follow any `:`. */
const DATED = [
  `\\d{4}-\\d\\d-\\d\\d(?:t?${TIME})?`,
  "\\d{1,4}/\\d{1,2}/\\d{1,4}",
  "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\\p{L}\\p{N}])",
]
const SPOKEN = [
  "\\d{1,2}\\.\\d{1,2}\\.\\d{4}(?!\\.?\\d)",
  `${WEEKDAY}${DAY}[\\s-]+${MONTH}(?![\\p{L}])\\.?(?:[\\s-]+\\d{4})?`,
  `${WEEKDAY}${MONTH}\\.?\\s+${DAY}(?![\\p{L}\\p{N}:])(?:,?\\s+\\d{4})?`,
  TIME,
]
/** Dates, times of day and UUIDs: they hold punctuation, so they go before the words are told apart. A time may follow
 * `name:`, but not a group of an address, which has no letter past `f`. */
const VARYING = new RegExp(`(?<![\\p{L}\\p{N}.])(?:${DATED.join("|")}|(?:(?<!:)|(?<=[g-z_][a-z\\d_]{0,30}:))(?:${SPOKEN.join("|")}))`, "gu")

const CHAR = "[\\p{L}\\p{M}\\p{N}%‰°µ:]"
/** A word keeps the `-`, `_` and `.` inside it, so that `db-1` stays one name; a `,` only between digits. */
const WORD = new RegExp(`${CHAR}+(?:(?:[-_.]|(?<=\\d),(?=\\d))${CHAR}+)*`, "gu")

const NUMBER = /^\d+(?:[.,]\d+)*(?:e\d+)?(?:%|‰|°[cf]?|ns|µs|us|ms|s|secs?|m|mins?|h|hrs?|d|w|y|[kmgtp]i?b?|b|[kmgt]?bps|[kmg]?hz|x|am|pm|st|nd|rd|th)?$/
const DURATION = /^(?:(?:\d+(?:\.\d+)?(?:ns|µs|us|ms|s|m|h|d|w))+|pt(?:\d+(?:\.\d+)?[hms])+)$/
/** The unit written apart from its number: `1 minute` and `2 minutes` must read the same. Not `us`, which is a word. */
const UNIT = /^(?:ns|µs|ms|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?|y|years?|am|pm|b|[kmgtp]i?b|[kmgt]?bps|[kmg]?hz)$/
const HEX = /^(?:0x[0-9a-f]+|(?=[a-f]*\d)[0-9a-f]{8,})$/

const varies = (word: string) => NUMBER.test(word) || DURATION.test(word) || HEX.test(word)

/** An IPv6 or MAC address names a machine, as an IPv4 address does. */
const address = (word: string) => /^[0-9a-f:.]+$/.test(word) && /[0-9a-f]/.test(word) && (word.includes("::") || word.split(":").length === 8 || /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(word))

/** The words of a run that holds `:`. An address may follow `name:`; only the last 9 parts can be one. */
function words(run: string) {
  if (address(run)) return [run]
  const parts = run.split(":")
  for (let i = Math.max(0, parts.length - 9); i < parts.length - 1; i++) {
    const tail = parts.slice(i).join(":")
    if (address(tail)) return [...parts.slice(0, i), tail]
  }
  return parts
}

export function gist(text: string): string {
  const plain = text.slice(0, 10_000).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
  const kept: string[] = []
  let number = false
  for (const [found] of plain.replace(VARYING, " ").matchAll(WORD)) {
    for (const word of words(found.replace(/^:(?!:)|(?<!:):$/g, ""))) {
      const after = number
      number = false
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(word) || address(word)) kept.push(word)
      // `5-10` and `5-minute` are all numbers and units; `eu-west-3` is a name.
      else if (word.split("-").every((part, i) => varies(part) || (i > 0 && UNIT.test(part)))) number = true
      else if (!(after && UNIT.test(word))) kept.push(...(/[\p{L}\p{N}]/u.test(word) ? [word.replace(/^[%‰°]+|[%‰°]+$/g, "")] : []))
    }
  }
  return kept.join(" ").slice(0, 200).trim()
}
