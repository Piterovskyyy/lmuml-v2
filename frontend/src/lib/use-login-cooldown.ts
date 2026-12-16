import { useEffect, useState } from "react";

export const loginLimitMessage = "Za dużo prób logowania. Poczekaj, aż odliczanie się skończy.";

export function useLoginCooldown(login: string) {
  const [limit, setLimit] = useState<{ login: string; until: number } | null>(null);
  const [seconds, setSeconds] = useState(0);
  const normalized = login.trim().toLowerCase();

  useEffect(() => {
    if (!limit) return;
    const until = limit.until;
    function tick() {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0) setLimit(null);
    }
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [limit]);

  function start(seconds: number) {
    setLimit({ login: normalized, until: Date.now() + seconds * 1000 });
    setSeconds(seconds);
  }

  return {
    start,
    label: limit?.login === normalized && seconds > 0 ? `Spróbuj za ${seconds} s` : null,
  };
}
