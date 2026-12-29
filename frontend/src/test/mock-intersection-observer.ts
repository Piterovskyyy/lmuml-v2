import { act } from "@testing-library/react";
import { vi } from "vitest";

/** Moves a watched element off the screen or back on it. */
export function mockIntersectionObserver() {
  const watched = new Map<Element, (onScreen: boolean) => void>();

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly targets = new Set<Element>();

      constructor(private readonly notify: IntersectionObserverCallback) {}

      observe(target: Element) {
        this.targets.add(target);
        watched.set(target, (isIntersecting) =>
          this.notify(
            [{ target, isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }

      disconnect() {
        for (const target of this.targets) watched.delete(target);
        this.targets.clear();
      }
    },
  );

  return (element: Element, onScreen: boolean) => {
    const report = watched.get(element);
    if (!report) throw new Error("Nothing watches this element.");
    act(() => report(onScreen));
  };
}
