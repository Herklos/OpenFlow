// The Go to field: every word typed must be found; names that start with what was typed come first.
export type Entry = { id: string; label: string; detail?: string; group: "Actions" | "Domains" | "Flows" | "Records" | "Runs" }

const ORDER = { Actions: 0, Domains: 1, Flows: 2, Records: 3, Runs: 4 }

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

function scoreFor(words: string[]) {
  const whole = words.join(" ")
  return (entry: Entry) => {
    const label = entry.label.toLowerCase()
    return label.startsWith(whole) ? 0 : label.includes(whole) ? 1 : 2
  }
}

export function findEntries(entries: Entry[], query: string, limit = 12): Entry[] {
  const words = wordsOf(query)
  const score = scoreFor(words)
  const found = entries.filter((entry) => {
    const text = `${entry.label} ${entry.detail ?? ""} ${entry.group}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  // Grouped as they are shown, so arrow keys walk the list in reading order.
  if (!words.length) return found.sort((a, b) => ORDER[a.group] - ORDER[b.group]).slice(0, limit)
  return found.sort((a, b) => score(a) - score(b)).slice(0, limit).sort((a, b) => ORDER[a.group] - ORDER[b.group])
}

/** The records come from the server, which also looks in their fields and texts: those found by title go first. */
export function withRecords(found: Entry[], records: Entry[], query: string, limit = 6): Entry[] {
  const score = scoreFor(wordsOf(query))
  const best = [...records].sort((a, b) => score(a) - score(b)).slice(0, limit)
  return [...found, ...best].sort((a, b) => ORDER[a.group] - ORDER[b.group])
}
