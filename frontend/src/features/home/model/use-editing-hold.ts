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
 * New results, a lost connection or a kickoff change the height of what is above the fields.
 * Remember where on the screen the fields are and scroll back to it before that layout is painted.
 * Scroll anchoring does not help: WebKit has none, and Chrome jumps to the top when the first
 * kickoff reorders the cards.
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
    const measure = () =>
      fields.current && {
        top: fields.current.getBoundingClientRect().top,
        scrolled: window.scrollY,
        width: page.clientWidth,
      };
    // The browser scrolls a page that gets shorter than the player has scrolled, even when the
    // content comes back in the same frame. So the page keeps its height until the fields are in
    // their place, and only the player or the app can scroll it in the meantime.
    const keepHeight = () => {
      style.minHeight = `${document.body.getBoundingClientRect().height}px`;
    };

    let last = measure();
    let place = last?.top ?? 0;
    const keepPlace = () => {
      const next = measure();
      if (last && next && next.width === last.width) {
        if (next.scrolled !== last.scrolled) place = last.top - (next.scrolled - last.scrolled);
        // At the edge of the page a part of the distance is left. The place stays the same, so
        // the fields return to it with the content, unless the player scrolls in the meantime.
        const distance = next.top - place;
        if (Math.abs(distance) >= 1) window.scrollBy({ top: distance, behavior: "instant" });
      } else {
        // Turning the phone lays out everything again, and the browser picks the place itself.
        place = next?.top ?? 0;
      }
      keepHeight();
      last = measure();
    };
    // The player aims at what is on the screen now, also when the fields could not go back.
    const acceptPlace = () => {
      keepPlace();
      place = last?.top ?? 0;
    };

    // On a wide screen a card can change its height without changing the height of the page.
    const layout = new ResizeObserver(keepPlace);
    for (const part of [document.body, ...page.children]) layout.observe(part);
    // The first kickoff adds the card of live matches.
    const cards = new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) if (node instanceof Element) layout.observe(node);
    });
    cards.observe(page, { childList: true });
    const actions = ["pointerdown", "input"];
    for (const action of actions) window.addEventListener(action, acceptPlace, { capture: true });
    style.setProperty("overflow-anchor", "none");
    keepHeight();
    return () => {
      layout.disconnect();
      cards.disconnect();
      for (const action of actions)
        window.removeEventListener(action, acceptPlace, { capture: true });
      style.removeProperty("overflow-anchor");
      style.removeProperty("min-height");
    };
  }, [active, card, fields]);
}
