import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Covers the time from when the player starts to edit a card until the card is out of sight.
 * Until then it keeps a value, and the fields keep their place on the screen.
 * Losing focus is not enough: Safari takes it from a field before a tapped button gets its click.
 */
export function useEditingHold<Value>() {
  const card = useRef<HTMLElement>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<{ value: Value }>();
  const release = useCallback(() => setHeld(undefined), []);

  const cardRef = useCallback(
    (element: HTMLElement) => {
      card.current = element;
      const observer = new IntersectionObserver((entries) => {
        if (!entries.at(-1)?.isIntersecting) release();
      });
      const releaseWhenHidden = () => {
        if (document.hidden) release();
      };
      observer.observe(element);
      document.addEventListener("visibilitychange", releaseWhenHidden);
      return () => {
        card.current = null;
        observer.disconnect();
        document.removeEventListener("visibilitychange", releaseWhenHidden);
        release();
      };
    },
    [release],
  );
  useScrollWithLayout(Boolean(held), card, fieldsRef);

  return {
    card,
    cardRef,
    fieldsRef,
    held,
    hold: (value: Value) => setHeld((current) => current ?? { value }),
  };
}

/**
 * New results, a lost connection or a kickoff change the height of what is above the fields,
 * so scroll by the same distance before that layout is painted. Scroll anchoring does not help:
 * WebKit has none, and Chrome jumps to the top when the first kickoff reorders the cards.
 */
function useScrollWithLayout(
  active: boolean,
  card: RefObject<HTMLElement | null>,
  fields: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const page = card.current?.parentElement;
    if (!active || !page) return;
    const { style } = document.documentElement;
    style.setProperty("overflow-anchor", "none");
    // The place in the document does not depend on how far the player has scrolled.
    const measure = () => ({
      top: fields.current && fields.current.getBoundingClientRect().top + window.scrollY,
      width: page.clientWidth,
    });
    let last = measure();
    // At the edge of the page a part of the distance is left. When the content comes back,
    // the page must not scroll by that part, unless the player has scrolled in the meantime.
    let left = { distance: 0, at: window.scrollY };
    const observer = new ResizeObserver(() => {
      const next = measure();
      const before = window.scrollY;
      let distance = before === left.at ? left.distance : 0;
      // Turning the phone lays out everything again, and the browser picks the place itself.
      if (last.top !== null && next.top !== null && next.width === last.width) {
        distance += next.top - last.top;
        if (distance) window.scrollBy({ top: distance, behavior: "instant" });
        distance -= window.scrollY - before;
      } else {
        distance = 0;
      }
      left = { distance, at: window.scrollY };
      last = next;
    });
    // On a wide screen a card can change its height without changing the height of the page.
    for (const part of [page, ...page.children]) observer.observe(part);
    return () => {
      observer.disconnect();
      style.removeProperty("overflow-anchor");
    };
  }, [active, card, fields]);
}
