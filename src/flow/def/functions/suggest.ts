// Nearest names for error messages. Apart from check.ts, which reads files: the web editor parses expressions too.
/** Edit distance; two swapped neighbours count as one. */
function distance(a: string, b: string): number {
  let before: number[] = []
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j]!, before[j - 2]! + 1)
    }
    before = row
    row = next
  }
  return row[b.length]!
}

export const closest = (word: string, names: readonly string[]) => names.map((name) => ({ name, d: distance(word.slice(0, 40), name) })).sort((a, b) => a.d - b.d)[0]

/** `, did you mean "x"?` for a mistyped command or name, or nothing. */
export function didYouMean(word: string, names: readonly string[]): string {
  const best = closest(word, names)
  if (best && best.d <= Math.max(1, Math.floor(word.length / 3))) return `, did you mean "${best.name}"?`
  // `triage` for `ticket-triage`: a word that only one name holds.
  const holding = word.length >= 4 ? names.filter((name) => name.includes(word)) : []
  return holding.length === 1 ? `, did you mean "${holding[0]}"?` : ""
}
