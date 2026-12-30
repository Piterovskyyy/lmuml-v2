import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A part of the page that is hidden for a moment loses the focus, and what the player types next
 * goes nowhere. Gives it back, unless the player has scrolled away or moved on to something else.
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
    if (!(field instanceof HTMLElement) || !document.activeElement?.contains(field)) return;
    const { top, bottom } = field.getBoundingClientRect();
    const onScreen = top >= 0 && bottom <= window.innerHeight;
    // A phone may open the keyboard for a text field and scroll to it, just as the player taps.
    const opensKeyboard =
      field.matches("input, textarea") && window.matchMedia("(pointer: coarse)").matches;
    if (onScreen && !opensKeyboard) field.focus({ preventScroll: true });
  }, [available, part]);
}
