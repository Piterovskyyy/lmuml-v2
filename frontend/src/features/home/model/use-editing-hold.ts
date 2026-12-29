import { useCallback, useRef, useState } from "react";

/**
 * Keeps a value from the player's first change in a card until the card is out of sight.
 * Losing focus is not enough: Safari takes it from a field before a tapped button gets its click.
 */
export function useEditingHold<Value>() {
  const card = useRef<HTMLElement>(null);
  const [held, setHeld] = useState<{ value: Value }>();
  const [editing, setEditing] = useState(false);
  const release = useCallback(() => setHeld(undefined), []);

  const cardRef = useCallback(
    (element: HTMLElement) => {
      card.current = element;
      const leave = () => {
        release();
        setEditing(false);
      };
      const observer = new IntersectionObserver((entries) => {
        if (!entries.at(-1)?.isIntersecting) leave();
      });
      const releaseWhenHidden = () => {
        if (document.hidden) leave();
      };
      observer.observe(element);
      document.addEventListener("visibilitychange", releaseWhenHidden);
      return () => {
        card.current = null;
        observer.disconnect();
        document.removeEventListener("visibilitychange", releaseWhenHidden);
        leave();
      };
    },
    [release],
  );

  return {
    card,
    cardRef,
    held,
    /** From the first change until the card is out of sight, also after a release. */
    editing,
    hold: (value: Value) => {
      setHeld((current) => current ?? { value });
      setEditing(true);
    },
    release,
  };
}
