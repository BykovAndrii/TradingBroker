// Tooltip on a small "?" button: appears on hover or keyboard focus after a short delay.
// The text exists in the DOM only while visible, so a test has to hover first.

import { useId, useRef, useState } from "react";

export function Tooltip({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), 200);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  return (
    <span className="tooltip-anchor" onMouseEnter={show} onMouseLeave={hide}>
      <button
        type="button"
        className="tooltip-trigger"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(event) => event.key === "Escape" && hide()}
      >
        ?
      </button>
      {open && (
        <span role="tooltip" id={id} className="tooltip">
          {text}
        </span>
      )}
    </span>
  );
}
