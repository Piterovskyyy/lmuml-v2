import { useEffect, useEffectEvent } from "react";

/** Runs when the player opens another page or puts the browser tab in the background. */
export function usePageLeave(active: boolean, leave: () => void) {
  const onLeave = useEffectEvent(leave);
  useEffect(() => {
    if (!active) return;
    const leaveWhenHidden = () => {
      if (document.hidden) onLeave();
    };
    document.addEventListener("visibilitychange", leaveWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", leaveWhenHidden);
      onLeave();
    };
  }, [active]);
}
