import { useEffect, useId, useRef, useState } from "react";

function dialogsInHistory(): string[] {
  return window.history.state?.dialogs ?? [];
}

/**
 * Gives an open dialog its own history entry, so Back closes it and leaves the page as it was.
 *
 * The address stays the same (including the selected round). A page can have many dialogs of one
 * kind, so an entry names the trigger. It also keeps the dialogs underneath.
 */
export function useDialogHistory() {
  // Entries outlive a reload, while useId starts again and can repeat the name in an old entry.
  const trigger = performance.timeOrigin + useId();
  const openedAt = useRef(window.location.hash);
  const [visited, setVisited] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!visited) return;
    function sync() {
      setOpen(window.location.hash === openedAt.current && dialogsInHistory().includes(trigger));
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
        const dialogs = [...dialogsInHistory(), trigger];
        window.history.pushState({ ...window.history.state, dialogs }, "");
        setVisited(true);
      } catch {
        // A browser may throttle history writes. Keep the dialog usable.
      }
    } else if (dialogsInHistory().includes(trigger)) {
      window.history.back();
    }
    setOpen(next);
  }

  /** Focus returns to the trigger, or to the page when another one opened under the dialog. */
  function onCloseAutoFocus(event: Event) {
    if (openedAt.current !== window.location.hash) focusPageOnClose(event);
  }

  return { open, changeOpen, openedAt, onCloseAutoFocus };
}

/** Use when a dialog closes because the page changed and its trigger is no longer visible. */
export function focusPageOnClose(event: Event) {
  event.preventDefault();
  document.querySelector<HTMLElement>("#main-content main")?.focus({ preventScroll: true });
}
