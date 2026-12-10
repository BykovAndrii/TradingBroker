// Buy or sell dialog: order type, quantity, limit price, live calculation of amount,
// commission and total, then POST /orders.
//
// The dialog warns about missing cash or shares but does not block the order:
// the business rules are the server's job (not enough cash → order "rejected",
// not enough shares → 409), and both must be reachable from the UI.

import { useState, type FormEvent } from "react";
import { ApiError, api, errorMessage, fieldErrors } from "../api/client";
import type { Order, OrderSide } from "../api/types";
import { money } from "../lib/format";
import { randomKey } from "../lib/randomKey";
import { isValidPrice, isValidQuantity, orderPreview } from "../lib/rules";
import { Modal } from "./Modal";
import { useToast } from "./Toast";
import { Tooltip } from "./Tooltip";

interface OrderDialogProps {
  side: OrderSide;
  ticker: string;
  name: string;
  marketPrice: number;
  available: number; // buy: available cash; sell: shares available to sell
  onClose(): void;
  onPlaced(order: Order): void;
}

const COMMISSION_HELP = "Commission is 0.5% of the amount (price × quantity), but not less than 1.00. Rounded half up to cents.";

function placedMessage(order: Order): { kind: "success" | "info" | "error"; text: string } {
  const verb = order.side === "buy" ? "bought" : "sold";
  if (order.status === "filled") {
    return { kind: "success", text: `Order #${order.id} filled: ${verb} ${order.quantity} ${order.ticker} at ${money(order.price)}.` };
  }
  if (order.status === "new") {
    return {
      kind: "info",
      text: `Limit order #${order.id} placed: ${order.side} ${order.quantity} ${order.ticker} at ${money(order.limitPrice ?? order.price)} or better.`,
    };
  }
  return { kind: "error", text: `Order #${order.id} rejected: not enough cash.` };
}

export function OrderDialog({ side, ticker, name, marketPrice, available, onClose, onPlaced }: OrderDialogProps) {
  const toast = useToast();
  const [type, setType] = useState<"market" | "limit">("market");
  const [quantity, setQuantity] = useState("");
  const [limitPrice, setLimitPrice] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // One key per dialog: a double click or a retry cannot create a second order
  const [idempotencyKey] = useState(randomKey);

  const price = type === "market" ? marketPrice : isValidPrice(limitPrice) ? Number(limitPrice) : null;
  const preview = isValidQuantity(quantity) && price !== null ? orderPreview(side, Number(quantity), price) : null;
  const action = side === "buy" ? "Buy" : "Sell";

  // A field error goes away as soon as the user edits that field
  const clearError = (field: string) => {
    if (errors[field]) setErrors(({ [field]: _removed, ...rest }) => rest);
  };

  const validate = () => {
    const found: Record<string, string> = {};
    if (!quantity.trim()) found.quantity = "Enter a quantity.";
    else if (!isValidQuantity(quantity)) found.quantity = "Quantity must be a whole number greater than 0.";
    if (type === "limit") {
      if (!limitPrice.trim()) found.limitPrice = "Enter a limit price.";
      else if (!isValidPrice(limitPrice)) found.limitPrice = "Limit price must be greater than 0, with at most 2 decimals.";
    }
    return found;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) return;

    setSubmitting(true);
    try {
      const order = await api<Order>("/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: { ticker, side, quantity: Number(quantity), ...(type === "limit" ? { limitPrice: Number(limitPrice) } : {}) },
      });
      const message = placedMessage(order);
      toast[message.kind](message.text);
      onPlaced(order);
    } catch (error) {
      // 400/422 point at fields; a 409 is about the whole order and is shown once, below
      setErrors(error instanceof ApiError && error.status !== 409 ? fieldErrors(error) : {});
      setFormError(errorMessage(error));
      setSubmitting(false);
    }
  };

  // Warnings before sending; once the server has answered, its message replaces them
  const shortOfCash = !formError && side === "buy" && preview !== null && preview.total > available;
  const shortOfShares = !formError && side === "sell" && isValidQuantity(quantity) && Number(quantity) > available;

  return (
    <Modal
      title={`${action} ${ticker}`}
      onClose={onClose}
      testId="order-dialog"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="order-form" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Placing order…" : `Confirm ${side}`}
          </button>
        </>
      }
    >
      <form id="order-form" className="form" onSubmit={submit} noValidate>
        <p className="muted">
          {name}, market price <strong data-testid="dialog-market-price">{money(marketPrice)}</strong>
        </p>

        <fieldset className="segmented">
          <legend>Order type</legend>
          <label>
            <input type="radio" name="orderType" value="market" checked={type === "market"} onChange={() => setType("market")} />
            Market
          </label>
          <label>
            <input type="radio" name="orderType" value="limit" checked={type === "limit"} onChange={() => setType("limit")} />
            Limit
          </label>
        </fieldset>

        <div className="field">
          <label htmlFor="order-quantity">Quantity</label>
          <input
            id="order-quantity"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value);
              clearError("quantity");
              setFormError("");
            }}
            aria-invalid={errors.quantity ? true : undefined}
            aria-describedby={errors.quantity ? "order-quantity-error" : undefined}
          />
          {errors.quantity && (
            <p className="field-error" id="order-quantity-error">
              {errors.quantity}
            </p>
          )}
        </div>

        {type === "limit" && (
          <div className="field">
            <label htmlFor="order-limit-price">Limit price</label>
            <input
              id="order-limit-price"
              type="text"
              inputMode="decimal"
              placeholder={money(marketPrice).replace(/,/g, "")}
              value={limitPrice}
              onChange={(event) => {
                setLimitPrice(event.target.value);
                clearError("limitPrice");
              }}
              aria-invalid={errors.limitPrice ? true : undefined}
              aria-describedby="order-limit-hint"
            />
            <p className="hint" id="order-limit-hint">
              {side === "buy" ? "Fills when the price is at or below this level." : "Fills when the price is at or above this level."}
            </p>
            {errors.limitPrice && <p className="field-error">{errors.limitPrice}</p>}
          </div>
        )}

        <dl className="order-summary" data-testid="order-summary">
          <div>
            <dt>Amount</dt>
            <dd data-testid="summary-amount">{preview ? money(preview.amount) : "—"}</dd>
          </div>
          <div>
            <dt>
              Commission <Tooltip label="How commission is calculated" text={COMMISSION_HELP} />
            </dt>
            <dd data-testid="summary-commission">{preview ? money(preview.commission) : "—"}</dd>
          </div>
          <div className="order-summary-total">
            <dt>{side === "buy" ? "Total to pay" : "Total to receive"}</dt>
            <dd data-testid="summary-total">{preview ? money(preview.total) : "—"}</dd>
          </div>
          <div>
            <dt>{side === "buy" ? "Available cash" : "Shares available"}</dt>
            <dd>{side === "buy" ? money(available) : available}</dd>
          </div>
        </dl>

        {shortOfCash && (
          <p className="warning" data-testid="funds-warning">
            The total is more than your available cash. The order will be created with status “rejected”.
          </p>
        )}
        {shortOfShares && (
          <p className="warning">You have {available} shares available. The server will refuse a bigger sell order.</p>
        )}
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
      </form>
    </Modal>
  );
}
