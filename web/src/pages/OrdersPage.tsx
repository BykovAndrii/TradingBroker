// Orders: status and period filters (custom calendar), cancel with a confirmation dialog, toast.
//
// Testability: every "Cancel" button has an id that changes on each page load,
// and the same text appears in every cancellable row and in the dialog.

import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, errorMessage, query } from "../api/client";
import { ORDER_STATUSES, type Order, type Page } from "../api/types";
import { DatePicker } from "../components/DatePicker";
import { Modal } from "../components/Modal";
import { Pagination } from "../components/Pagination";
import { Spinner } from "../components/Spinner";
import { useToast } from "../components/Toast";
import { dynamicId } from "../lib/dynamicId";
import { capitalize, dateTime, money } from "../lib/format";
import { useApi } from "../lib/useApi";

const PAGE_SIZE = 10;

export function OrdersPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const page = Number(params.get("page")) || 1;
  const [cancelling, setCancelling] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);

  const periodError = from && to && from > to ? "The start date must not be later than the end date." : "";
  const { data, error, loading, reload } = useApi<Page<Order>>(
    periodError ? null : `/orders${query({ status, from, to, page, size: PAGE_SIZE })}`,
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

  const confirmCancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await api<Order>(`/orders/${cancelling.id}/cancel`, { method: "POST" });
      toast.success(`Order #${cancelling.id} cancelled.`);
    } catch (cancelError) {
      toast.error(`Order #${cancelling.id} was not cancelled: ${errorMessage(cancelError)}`);
    } finally {
      setBusy(false);
      setCancelling(null);
      reload();
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1>Orders</h1>
        <p className="muted">Only orders with status New can be cancelled.</p>
      </div>

      <div className="toolbar toolbar-filters">
        <div className="field field-inline">
          <label htmlFor="orders-status">Status</label>
          <select id="orders-status" className="select" value={status} onChange={(event) => update({ status: event.target.value })}>
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {capitalize(value)}
              </option>
            ))}
          </select>
        </div>
        <DatePicker label="From" value={from} onChange={(value) => update({ from: value })} testId="orders-from" />
        <DatePicker label="To" value={to} onChange={(value) => update({ to: value })} testId="orders-to" />
        {(status || from || to) && (
          <button type="button" className="btn btn-ghost" onClick={() => setParams(new URLSearchParams())}>
            Reset filters
          </button>
        )}
      </div>

      {periodError && (
        <p className="form-error" role="alert">
          {periodError}
        </p>
      )}
      {loading && !data && <Spinner label="Loading orders" />}
      {error !== undefined && (
        <p className="form-error" role="alert">
          {errorMessage(error)}
        </p>
      )}

      {data && !periodError && (
        <>
          <table className="table" aria-busy={loading}>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Placed</th>
                <th scope="col">Instrument</th>
                <th scope="col">Side</th>
                <th scope="col">Type</th>
                <th scope="col" className="num">
                  Quantity
                </th>
                <th scope="col" className="num">
                  Price
                </th>
                <th scope="col" className="num">
                  Total
                </th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((order) => (
                <tr key={order.id}>
                  <td>#{order.id}</td>
                  <td>{dateTime(order.createdAt)}</td>
                  <td>
                    <Link to={`/market/${order.ticker}`} className="ticker">
                      {order.ticker}
                    </Link>
                  </td>
                  <td>{capitalize(order.side)}</td>
                  <td>{capitalize(order.type)}</td>
                  <td className="num">{order.quantity}</td>
                  <td className="num">{money(order.price)}</td>
                  <td className="num">{money(order.total)}</td>
                  <td>
                    <span className={`badge badge-${order.status}`} data-status={order.status}>
                      {capitalize(order.status)}
                    </span>
                    {order.rejectReason === "INSUFFICIENT_FUNDS" && <small className="reject-reason">Not enough cash</small>}
                  </td>
                  <td>
                    {order.status === "new" && (
                      <button
                        type="button"
                        id={dynamicId(`cancel-order-${order.id}`)}
                        className="btn btn-small btn-danger-ghost"
                        onClick={() => setCancelling(order)}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {data.items.length === 0 && (
            <div className="empty">
              {status || from || to ? (
                <p>No orders match these filters.</p>
              ) : (
                <>
                  <p>No orders yet. Orders appear here after you buy or sell on the market.</p>
                  <Link to="/market" className="btn btn-primary">
                    Go to the market
                  </Link>
                </>
              )}
            </div>
          )}

          <div className="table-footer">
            <span className="muted">
              {data.totalItems} {data.totalItems === 1 ? "order" : "orders"}
            </span>
            <Pagination page={page} totalPages={data.totalPages} onChange={(next) => update({ page: String(next) })} />
          </div>
        </>
      )}

      {cancelling && (
        <Modal
          title={`Cancel order #${cancelling.id}?`}
          onClose={() => !busy && setCancelling(null)}
          testId="cancel-dialog"
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setCancelling(null)} disabled={busy}>
                Keep order
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void confirmCancel()} disabled={busy}>
                {busy ? "Cancelling…" : "Cancel order"}
              </button>
            </>
          }
        >
          <p>
            {capitalize(cancelling.side)} {cancelling.quantity} {cancelling.ticker} with limit price {money(cancelling.limitPrice ?? cancelling.price)}.
          </p>
          <p className="muted">
            {cancelling.side === "buy"
              ? "The money reserved for this order becomes available again."
              : "The shares reserved for this order become available again."}
          </p>
        </Modal>
      )}
    </div>
  );
}
