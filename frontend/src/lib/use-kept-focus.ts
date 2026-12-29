import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A part of the page that is hidden for a moment loses the focus, and what the player types next
 * goes nowhere. Gives it back, unless the player has moved on to something else.
 */
export function useKeptFocus(part: RefObject<HTMLElement | null>, available: boolean) {
  const lost = useRef<Element>(null);

  useLayoutEffect(() => {
    if (!available) {
      const { activeElement } = document;
      lost.current = part.current?.contains(activeElement) ? activeElement : null;
      return;
    }
    const field = lost.current;
    lost.current = null;
    // Without a focused control the page itself or its main part is the active element.
    if (field instanceof HTMLElement && document.activeElement?.contains(field)) {
      field.focus({ preventScroll: true });
    }
  }, [available, part]);
}
