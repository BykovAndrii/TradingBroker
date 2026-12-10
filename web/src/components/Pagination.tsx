// Previous / next pages with "Page 2 of 3". Hidden when everything fits on one page.

export function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange(page: number): void }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Pagination">
      <button type="button" className="btn btn-ghost" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ‹ Prev
      </button>
      <span className="pagination-status" data-testid="page-status">
        Page {page} of {totalPages}
      </span>
      <button type="button" className="btn btn-ghost" aria-label="Next page" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next ›
      </button>
    </nav>
  );
}
