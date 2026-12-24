// A cron line in words, for the shapes people use. Any other shape stays as written.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

export function cronWords(cron: string): string {
  const [minute, hour, day, month, weekday, ...rest] = cron.trim().split(/\s+/)
  const raw = `cron "${cron}"`
  if (weekday === undefined || rest.length || month !== "*") return raw
  if (day === "*" && weekday === "*" && hour === "*") {
    const every = /^\*\/(\d+)$/.exec(minute!)?.[1]
    return every ? `every ${every} minutes` : minute === "0" ? "every hour" : raw
  }
  if (!/^\d+$/.test(minute!) || !/^\d+$/.test(hour!)) return raw
  const at = `at ${hour!.padStart(2, "0")}:${minute!.padStart(2, "0")}`
  if (day === "*") {
    if (weekday === "*") return `every day ${at}`
    if (weekday === "1-5") return `every weekday ${at}`
    return /^[0-7]$/.test(weekday) ? `every ${DAYS[Number(weekday)]} ${at}` : raw
  }
  return weekday === "*" && /^\d+$/.test(day!) ? `on day ${day} of each month ${at}` : raw
}
