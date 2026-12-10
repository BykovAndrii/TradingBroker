// Account history: every deposit, buy, sell and commission. Period filter with native date fields
// (compare with the custom calendar on the Orders page), rows per page, CSV download.

import { useState } from "react";
import { useSearchParams } from "react-router";
import { downloadFile, errorMessage, query } from "../api/client";
import { TRANSACTION_TYPES, type Page, type Transaction } from "../api/types";
import { Pagination } from "../components/Pagination";
import { Spinner } from "../components/Spinner";
import { useToast } from "../components/Toast";
import { capitalize, dateTime, money, signedMoney, trend } from "../lib/format";
import { useApi } from "../lib/useApi";

const PAGE_SIZES = [10, 20, 50];

export function HistoryPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const type = params.get("type") ?? "";
  const page = Number(params.get("page")) || 1;
  const size = PAGE_SIZES.includes(Number(params.get("size"))) ? Number(params.get("size")) : PAGE_SIZES[0]!;
  const [exporting, setExporting] = useState(false);

  const periodError = from && to && from > to ? "“From” must not be later than “To”." : "";
  const filters = { from, to, type };
  const { data, error, loading } = useApi<Page<Transaction>>(
    periodError ? null : `/transactions${query({ ...filters, page, size })}`,
  );

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadFile(`/transactions/export${query(filters)}`, "text/csv", "transactions.csv");
    } catch (exportError) {
      toast.error(`Export failed: ${errorMessage(exportError)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div className="page-header page-header-row">
        <div>
          <h1>History</h1>
          <p className="muted">The sum of all amounts equals your balance.</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => void exportCsv()} disabled={exporting || Boolean(periodError)}>
          {exporting ? "Preparing file…" : "Export CSV"}
        </button>
      </div>

      <div className="toolbar toolbar-filters">
        <div className="field field-inline">
          <label htmlFor="history-from">From</label>
          <input id="history-from" type="date" value={from} onChange={(event) => update({ from: event.target.value })} />
        </div>
        <div className="field field-inline">
          <label htmlFor="history-to">To</label>
          <input id="history-to" type="date" value={to} onChange={(event) => update({ to: event.target.value })} />
        </div>
        <div className="field field-inline">
          <label htmlFor="history-type">Type</label>
          <select id="history-type" className="select" value={type} onChange={(event) => update({ type: event.target.value })}>
            <option value="">All types</option>
            {TRANSACTION_TYPES.map((value) => (
              <option key={value} value={value}>
                {capitalize(value)}
              </option>
            ))}
          </select>
        </div>
        {(from || to || type) && (
          <button type="button" className="btn btn-ghost" onClick={() => update({ from: "", to: "", type: "" })}>
            Reset filters
          </button>
        )}
      </div>

      {periodError && (
        <p className="form-error" role="alert">
          {periodError}
        </p>
      )}
      {loading && !data && <Spinner label="Loading history" />}
      {error !== undefined && (
        <p className="form-error" role="alert">
          {errorMessage(error)}
        </p>
      )}

      {data && !periodError && (
        <>
          <table className="table" data-testid="transactions-table" aria-busy={loading}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Type</th>
                <th scope="col">Description</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col" className="num">
                  Balance after
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>{dateTime(item.createdAt)}</td>
                  <td>{capitalize(item.type)}</td>
                  <td>{item.description}</td>
                  <td className={`num trend-${trend(item.amount)}`}>{signedMoney(item.amount)}</td>
                  <td className="num">{money(item.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.items.length === 0 && (
            <div className="empty">
              <p>No operations {from || to || type ? "match these filters" : "yet"}.</p>
            </div>
          )}

          <div className="table-footer">
            <div className="field field-inline">
              <label htmlFor="history-size">Rows per page</label>
              <select id="history-size" className="select" value={size} onChange={(event) => update({ size: event.target.value })}>
                {PAGE_SIZES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <Pagination page={page} totalPages={data.totalPages} onChange={(next) => update({ page: String(next) })} />
          </div>
        </>
      )}
    </div>
  );
}
