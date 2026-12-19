import { useEffect, useState } from 'react';

/** Counts down to a server time, corrected for a device clock that is wrong. */
export function useSecondsLeft(deadline: string, clockOffsetMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  return Math.max(0, Math.ceil((Date.parse(deadline) - (now + clockOffsetMs)) / 1000));
}
