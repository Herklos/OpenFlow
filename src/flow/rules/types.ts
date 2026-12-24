// What a rule is and what it answered. No imports: the web page reads these too.
export type Rule = {
  /** What the journal and `rules log` call it: `name`, else `<flow>/<node>` with a number for the second. */
  name: string
  /** Its place in the list. */
  at: number
  flow: string
  node: string
  when?: string
  choose: string
  max_per_day?: number
  allow_writes: boolean
}

export type Answered = { at: string; run: string; flow: string; node: string; index?: number; visit: number; choice: string; rule: string }
