import { useEffect, useState } from "react"

/** The clock, ticking while something on screen is still in progress. */
export function useNow(active = false): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), active ? 1000 : 30_000)
    return () => clearInterval(timer)
  }, [active])
  return now
}
