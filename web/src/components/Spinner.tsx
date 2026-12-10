// Loading indicator. Tests wait for it to disappear before reading the data.

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="spinner" role="status" data-testid="spinner">
      <span className="spinner-wheel" aria-hidden="true" />
      <span className="spinner-label">{label}…</span>
    </div>
  );
}
