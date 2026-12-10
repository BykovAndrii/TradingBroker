// Search with suggestions (ARIA combobox). Typing shows up to 5 matching instruments;
// choosing one opens its page, Enter without a choice filters the table.

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { api, query } from "../api/client";
import type { Instrument, Page } from "../api/types";

const DEBOUNCE_MS = 250;

export function SearchBox({ initial, onSearch }: { initial: string; onSearch(text: string): void }) {
  const navigate = useNavigate();
  const [text, setText] = useState(initial);
  const [suggestions, setSuggestions] = useState<Instrument[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const typed = useRef(false); // suggestions only after the user typed, not for the initial value

  useEffect(() => setText(initial), [initial]);

  useEffect(() => {
    const needle = text.trim();
    if (!typed.current || !needle) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api<Page<Instrument>>(`/instruments${query({ q: needle, size: 5 })}`)
        .then((page) => {
          if (cancelled) return;
          setSuggestions(page.items);
          setActive(-1);
          setOpen(true);
        })
        .catch(() => !cancelled && setSuggestions([]));
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text]);

  const choose = (instrument: Instrument) => {
    setOpen(false);
    navigate(`/market/${instrument.ticker}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const visible = open && suggestions.length > 0;
    if (event.key === "ArrowDown" && visible) {
      event.preventDefault();
      setActive((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && visible) {
      event.preventDefault();
      setActive((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = visible ? suggestions[active] : undefined;
      if (chosen) choose(chosen);
      else {
        setOpen(false);
        onSearch(text.trim());
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  const expanded = open && text.trim() !== "";

  return (
    <div className="searchbox">
      <input
        type="search"
        role="combobox"
        aria-label="Search by ticker or name"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        placeholder="Search by ticker or name"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          typed.current = true;
          setText(event.target.value);
          if (event.target.value === "") onSearch("");
        }}
        onKeyDown={onKeyDown}
        onFocus={() => suggestions.length && setOpen(true)}
        onBlur={() => setOpen(false)}
      />
      {expanded && (
        <ul className="suggestions" role="listbox" id={listId} aria-label="Suggestions">
          {suggestions.length === 0 && <li className="suggestions-empty">No matches</li>}
          {suggestions.map((instrument, index) => (
            <li
              key={instrument.ticker}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // mousedown, not click: the input loses focus (and closes the list) before click fires
              onMouseDown={(event) => {
                event.preventDefault();
                choose(instrument);
              }}
            >
              <strong>{instrument.ticker}</strong> {instrument.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
