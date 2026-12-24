// The Go to field: every word typed must be found; names that start with what was typed come first.
export type Entry = { id: string; label: string; detail?: string; group: "Actions" | "Domains" | "Flows" | "Records" | "Runs" }

export function findEntries(entries: Entry[], query: string, limit = 12): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const whole = words.join(" ")
  const score = (entry: Entry) => {
    const label = entry.label.toLowerCase()
    return label.startsWith(whole) ? 0 : label.includes(whole) ? 1 : 2
  }
  const found = entries.filter((entry) => {
    const text = `${entry.label} ${entry.detail ?? ""} ${entry.group}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const order = { Actions: 0, Domains: 1, Flows: 2, Records: 3, Runs: 4 }
  // Grouped as they are shown, so arrow keys walk the list in reading order.
  if (!words.length) return found.sort((a, b) => order[a.group] - order[b.group]).slice(0, limit)
  return found.sort((a, b) => score(a) - score(b)).slice(0, limit).sort((a, b) => order[a.group] - order[b.group])
}
