import { useEffect, useId, useRef, useState } from "react";

// Keep the route (including the selected round) intact. A match can have
// several triggers on the same page, so the history entry belongs to a trigger.
export function useMatchDialogHistory() {
  const trigger = useId();
  const openedAt = useRef(window.location.hash);
  const [visited, setVisited] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!visited) return;
    function sync() {
      setOpen(
        window.location.hash === openedAt.current && window.history.state?.matchDialog === trigger,
      );
    }
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, [trigger, visited]);

  function changeOpen(next: boolean) {
    if (next === open) return;
    if (next) {
      openedAt.current = window.location.hash;
      try {
        window.history.pushState({ ...window.history.state, matchDialog: trigger }, "");
        setVisited(true);
      } catch {
        // A browser may throttle history writes. Keep the dialog usable.
      }
    } else if (window.history.state?.matchDialog === trigger) {
      window.history.back();
    }
    setOpen(next);
  }

  return { open, changeOpen, openedAt };
}
