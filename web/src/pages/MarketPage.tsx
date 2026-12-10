// Market: all instruments with sorting, sector filter, search and pages.
// Filter state lives in the URL (/market?sector=energy&sort=-price&page=2), so a test can open it directly.
//
// Testability: the table has a data-testid; sortable headers are clickable <div>s, not buttons,
// and the sector <select> has no label on purpose.

import { Link, useSearchParams } from "react-router";
import { errorMessage, query } from "../api/client";
import { SECTORS, type Instrument, type Page } from "../api/types";
import { Pagination } from "../components/Pagination";
import { SearchBox } from "../components/SearchBox";
import { Spinner } from "../components/Spinner";
import { capitalize, money, signedMoney, signedPercent, trend } from "../lib/format";
import { useApi } from "../lib/useApi";

const PAGE_SIZE = 10;
// Quotes "load" for at least this long, so the spinner is always there to wait for
const QUOTES_MIN_LOADING_MS = 400;

const COLUMNS = [
  { field: "ticker", title: "Ticker" },
  { field: "name", title: "Name" },
  { field: "sector", title: "Sector" },
  { field: "price", title: "Price", numeric: true },
  { field: "changePercent", title: "Change today", numeric: true },
] as const;

export function MarketPage() {
  const [params, setParams] = useSearchParams();
  const page = Number(params.get("page")) || 1;
  const sort = params.get("sort") ?? "ticker";
  const sector = params.get("sector") ?? "";
  const q = params.get("q") ?? "";

  const { data, error, loading } = useApi<Page<Instrument>>(
    `/instruments${query({ page, size: PAGE_SIZE, sort, sector, q })}`,
    { minLoadingMs: QUOTES_MIN_LOADING_MS },
  );

  // Changing a filter or the sort order starts again from page 1
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const sortBy = (field: string) => update({ sort: sort === field ? `-${field}` : field === "ticker" ? "" : field });

  return (
    <div>
      <div className="page-header">
        <h1>Market</h1>
        <p className="muted">30 made-up companies. Prices are the same for everyone until an admin of your sandbox changes them.</p>
      </div>

      <div className="toolbar">
        <SearchBox initial={q} onSearch={(text) => update({ q: text })} />
        <select className="select" value={sector} onChange={(event) => update({ sector: event.target.value })}>
          <option value="">All sectors</option>
          {SECTORS.map((value) => (
            <option key={value} value={value}>
              {capitalize(value)}
            </option>
          ))}
        </select>
        {(q || sector || sort !== "ticker") && (
          <button type="button" className="btn btn-ghost" onClick={() => setParams(new URLSearchParams())}>
            Reset
          </button>
        )}
      </div>

      {loading && <Spinner label="Loading quotes" />}
      {error !== undefined && !loading && (
        <p className="form-error" role="alert">
          {errorMessage(error)}
        </p>
      )}

      {data && (
        <>
          <table className="table" data-testid="instruments-table" aria-busy={loading}>
            <thead>
              <tr>
                {COLUMNS.map((column) => {
                  const direction = sort === column.field ? "asc" : sort === `-${column.field}` ? "desc" : null;
                  return (
                    <th key={column.field} className={"numeric" in column ? "num" : undefined}>
                      <div className={`sort-header${direction ? ` sorted-${direction}` : ""}`} onClick={() => sortBy(column.field)}>
                        {column.title}
                        <span className="sort-arrow" aria-hidden="true">
                          {direction === "asc" ? "▲" : direction === "desc" ? "▼" : "↕"}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.items.map((instrument) => (
                <tr key={instrument.ticker}>
                  <td>
                    <Link to={`/market/${instrument.ticker}`} className="ticker">
                      {instrument.ticker}
                    </Link>
                  </td>
                  <td>{instrument.name}</td>
                  <td>{capitalize(instrument.sector)}</td>
                  <td className="num">{money(instrument.price)}</td>
                  <td className={`num trend-${trend(instrument.change)}`}>
                    {signedMoney(instrument.change)} ({signedPercent(instrument.changePercent)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.items.length === 0 && (
            <div className="empty">
              <p>No instruments match {q ? `“${q}”` : "these filters"}.</p>
              <button type="button" className="btn btn-ghost" onClick={() => setParams(new URLSearchParams())}>
                Clear search and filters
              </button>
            </div>
          )}

          <div className="table-footer">
            <span className="muted">
              {data.totalItems} {data.totalItems === 1 ? "instrument" : "instruments"}
            </span>
            <Pagination page={page} totalPages={data.totalPages} onChange={(next) => update({ page: String(next) })} />
          </div>
        </>
      )}
    </div>
  );
}
