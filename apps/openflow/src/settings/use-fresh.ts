import { useState } from "react"

/** A newer copy that came back from a change, shown until the next fetch brings its own. */
export function useFresh<T>(fetched: T | undefined): [T | undefined, (data: T) => void] {
  const [fresh, setFresh] = useState<{ data: T; over: T | undefined }>()
  return [fresh && fresh.over === fetched ? fresh.data : fetched, (data) => setFresh({ data, over: fetched })]
}
