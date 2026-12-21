import { useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { normalizedSearch } from "@/lib/normalize-search";
import { Input } from "./input";
import "./search-select.css";

export type SelectOption = { value: string; label: string };

type Props = {
  ref?: Ref<HTMLButtonElement>;
  id: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  searchLabel: string;
  placeholder?: string;
  disabled?: boolean;
};

export function SearchSelect({
  ref,
  id,
  value,
  options,
  onChange,
  searchLabel,
  placeholder,
  disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          ref={ref}
          id={id}
          type="button"
          className="search-select"
          role="combobox"
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          value={value}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <span>{selected?.label ?? placeholder}</span>
          <ChevronsUpDown size={18} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="search-select-panel"
          aria-label={searchLabel}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onCloseAutoFocus={(event) => {
            if (disabled) event.preventDefault();
          }}
        >
          <SearchOptions
            options={options}
            value={value}
            label={searchLabel}
            choose={(next) => {
              setOpen(false);
              onChange(next);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SearchOptions({
  options,
  value,
  label,
  choose,
}: {
  options: readonly SelectOption[];
  value: string;
  label: string;
  choose: (value: string) => void;
}) {
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const term = normalizedSearch(query.trim());
  const matches = options.filter((option) => normalizedSearch(option.label).includes(term));
  const active = Math.min(index, matches.length - 1);

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || active < 0) return;
    if (event.key === "Enter") {
      event.preventDefault();
      choose(matches[active].value);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      setIndex(next);
      list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
    }
  }

  return (
    <>
      <div className="search-select-query">
        <Search aria-hidden="true" size={18} />
        <Input
          type="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label={label}
          placeholder={label}
          value={query}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? listId + "-" + active : undefined}
          onKeyDown={handleKey}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
            if (list.current) list.current.scrollTop = 0;
          }}
        />
      </div>
      <p role="status" className={matches.length ? "sr-only" : "search-select-empty"}>
        {matches.length ? "Wyniki: " + matches.length : "Brak wyników. Spróbuj innej nazwy."}
      </p>
      <ul role="listbox" aria-label={label} id={listId} ref={list}>
        {matches.map((option, i) => (
          <li
            key={option.value}
            id={listId + "-" + i}
            role="option"
            aria-selected={value === option.value}
            data-active={active === i}
            onMouseMove={() => setIndex(i)}
            onClick={() => choose(option.value)}
          >
            <span>{option.label}</span>
            {value === option.value && <Check size={18} aria-hidden="true" />}
          </li>
        ))}
      </ul>
    </>
  );
}
