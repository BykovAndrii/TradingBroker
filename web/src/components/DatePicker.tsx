// Custom calendar (Orders page filter). The field is read-only: a date can only be picked
// in the calendar, so a test has to open it, move between months and click a day.
// Days are plain <div>s with a data-date attribute, not buttons.
// Dates are UTC days (YYYY-MM-DD), the same as the API period filter.

import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "./CloseIcon";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const iso = (date: Date) => date.toISOString().slice(0, 10);
const todayIso = () => iso(new Date());
const parse = (value: string) => new Date(`${value}T00:00:00Z`);

// 6 weeks starting on Monday, covering the whole month
function calendarDays(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const shift = (first.getUTCDay() + 6) % 7; // Monday = 0
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(Date.UTC(year, month, 1 - shift + index));
    return { date: iso(date), day: date.getUTCDate(), inMonth: date.getUTCMonth() === month };
  });
}

interface DatePickerProps {
  label: string;
  value: string; // YYYY-MM-DD or ""
  onChange(value: string): void;
  testId?: string;
}

export function DatePicker({ label, value, onChange, testId }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const date = parse(value || todayIso());
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open && value) {
      const date = parse(value);
      setView({ year: date.getUTCFullYear(), month: date.getUTCMonth() });
    }
    setOpen(!open);
  };
  const moveMonth = (delta: number) =>
    setView(({ year, month }) => {
      const date = new Date(Date.UTC(year, month + delta, 1));
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
    });
  const pick = (date: string) => {
    onChange(date);
    setOpen(false);
  };

  const today = todayIso();

  return (
    <div className="datepicker" ref={rootRef} data-testid={testId}>
      <label htmlFor={inputId}>{label}</label>
      <div className="datepicker-field">
        <input id={inputId} readOnly value={value} placeholder="Any date" onClick={toggle} />
        <button type="button" className="icon-button" aria-label={`Choose ${label.toLowerCase()} date`} aria-expanded={open} onClick={toggle}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect x="1.5" y="3" width="13" height="11.5" rx="1.5" fill="none" stroke="currentColor" />
            <path d="M1.5 6.5h13M5 1.5v3M11 1.5v3" stroke="currentColor" />
          </svg>
        </button>
        {value && (
          <button type="button" className="icon-button" aria-label={`Clear ${label.toLowerCase()} date`} onClick={() => onChange("")}>
            <CloseIcon />
          </button>
        )}
      </div>
      {open && (
        <div className="calendar" data-testid="calendar">
          <div className="calendar-header">
            <button type="button" className="icon-button" aria-label="Previous month" onClick={() => moveMonth(-1)}>
              ‹
            </button>
            <span className="calendar-title">
              {MONTHS[view.month]} {view.year}
            </span>
            <button type="button" className="icon-button" aria-label="Next month" onClick={() => moveMonth(1)}>
              ›
            </button>
          </div>
          <div className="calendar-grid">
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} className="calendar-weekday">
                {weekday}
              </div>
            ))}
            {calendarDays(view.year, view.month).map((day) => (
              <div
                key={day.date}
                className="calendar-day"
                data-date={day.date}
                data-outside={day.inMonth ? undefined : "true"}
                data-selected={day.date === value ? "true" : undefined}
                data-today={day.date === today ? "true" : undefined}
                onClick={() => pick(day.date)}
              >
                {day.day}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
