// "×" as an icon, not as text: otherwise it ends up in the text of toasts and dialogs
// and breaks assertions like toHaveText("Order #3 cancelled.").

export function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
