import { useEffect, useState } from 'react'

/** Seconds left until a server timestamp, corrected by the server/local clock offset. */
export function useCountdown(endsAt: number | null, clockOffset: number): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (endsAt === null) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [endsAt])

  return endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - (now + clockOffset)) / 1000))
}

export function formatSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
