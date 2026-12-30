import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useKeptFocus } from "./use-kept-focus";

function Card({ available }: { available: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  useKeptFocus(card, available);
  return (
    <main tabIndex={-1}>
      <div ref={card} inert={!available}>
        <input aria-label="Gole" />
        <button>Zapisz</button>
      </div>
    </main>
  );
}

afterEach(() => vi.unstubAllGlobals());

it.each([
  { control: "Gole", touch: false, top: 100, returned: true },
  { control: "Gole", touch: false, top: 5_000, returned: false },
  { control: "Gole", touch: false, top: -20, returned: false },
  { control: "Gole", touch: true, top: 100, returned: false },
  { control: "Zapisz", touch: true, top: 100, returned: true },
])(
  "gives the focus back: $returned, to $control at $top px, touch screen: $touch",
  ({ control, touch, top, returned }) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: touch && query === "(pointer: coarse)",
    }));
    const view = render(<Card available />);
    const element = screen.getByRole(control === "Gole" ? "textbox" : "button", { name: control });
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
      top,
      bottom: top + 48,
    } as DOMRect);
    act(() => element.focus());

    view.rerender(<Card available={false} />);
    // A browser takes the focus from a hidden field. This environment has to be told.
    act(() => screen.getByRole("main").focus());
    view.rerender(<Card available />);
    expect(returned ? element : screen.getByRole("main")).toHaveFocus();
  },
);
