import { useCallback, useRef, useState } from "react";

/**
 * Keeps a value from the player's first change in a card until the card is out of sight.
 * Losing focus is not enough: Safari takes it from a field before a tapped button gets its click.
 */
export function useEditingHold<Value>() {
  const card = useRef<HTMLElement>(null);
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

  return {
    card,
    cardRef,
    held,
    hold: (value: Value) => setHeld((current) => current ?? { value }),
    release,
  };
}
