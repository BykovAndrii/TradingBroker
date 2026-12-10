// One instrument: price, description, chart, your position, Buy and Sell.

import { useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, errorMessage } from "../api/client";
import type { Instrument, Portfolio, PriceHistory } from "../api/types";
import { OrderDialog } from "../components/OrderDialog";
import { PriceChart } from "../components/PriceChart";
import { Spinner } from "../components/Spinner";
import { capitalize, money, signedMoney, signedPercent, trend } from "../lib/format";
import { useApi } from "../lib/useApi";

const PERIODS = [7, 30, 90] as const;

export function InstrumentPage() {
  const ticker = (useParams().ticker ?? "").toUpperCase();
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [dialog, setDialog] = useState<"buy" | "sell" | null>(null);

  const instrument = useApi<Instrument>(`/instruments/${encodeURIComponent(ticker)}`);
  const history = useApi<PriceHistory>(`/instruments/${encodeURIComponent(ticker)}/history?days=${days}`);
  const portfolio = useApi<Portfolio>("/portfolio");

  if (instrument.error instanceof ApiError && (instrument.error.status === 404 || instrument.error.status === 400)) {
    return (
      <div className="empty">
        <h1>Instrument not found</h1>
        <p>There is no instrument with the ticker “{ticker}”.</p>
        <Link to="/market" className="btn btn-primary">
          Back to the market
        </Link>
      </div>
    );
  }
  if (instrument.error) {
    return (
      <p className="form-error" role="alert">
        {errorMessage(instrument.error)}
      </p>
    );
  }
  const data = instrument.data;
  if (!data) return <Spinner label="Loading instrument" />;

  const position = portfolio.data?.positions.find((item) => item.ticker === data.ticker);

  return (
    <div className="instrument">
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/market">Market</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{data.ticker}</span>
      </nav>

      <div className="instrument-head">
        <div>
          <h1>
            {data.name} <span className="ticker-tag">{data.ticker}</span>
          </h1>
          <p className="muted">{capitalize(data.sector)}</p>
        </div>
        <div className="instrument-quote">
          <p className="quote-price" data-testid="instrument-price">
            {money(data.price)}
          </p>
          <p className={`quote-change trend-${trend(data.change)}`}>
            {signedMoney(data.change)} ({signedPercent(data.changePercent)}) today
          </p>
        </div>
      </div>

      <p className="instrument-description">{data.description}</p>

      <section className="chart-panel" aria-labelledby="chart-title">
        <div className="chart-panel-head">
          <h2 id="chart-title">Price history</h2>
          <div className="period-switch" role="group" aria-label="Chart period">
            {PERIODS.map((period) => (
              <button key={period} type="button" aria-pressed={days === period} onClick={() => setDays(period)}>
                {period} days
              </button>
            ))}
          </div>
        </div>
        {history.data ? <PriceChart history={history.data} /> : <Spinner label="Loading chart" />}
      </section>

      <section className="position-panel" aria-labelledby="position-title">
        <h2 id="position-title">Your position</h2>
        {position ? (
          <dl className="figures">
            <div>
              <dt>Shares</dt>
              <dd>{position.quantity}</dd>
            </div>
            <div>
              <dt>Available to sell</dt>
              <dd>{position.availableQuantity}</dd>
            </div>
            <div>
              <dt>Average price</dt>
              <dd>{money(position.averagePrice)}</dd>
            </div>
            <div>
              <dt>Profit</dt>
              <dd className={`trend-${trend(position.profit)}`}>
                {signedMoney(position.profit)} ({signedPercent(position.profitPercent)})
              </dd>
            </div>
          </dl>
        ) : (
          <p className="muted">You do not own {data.ticker} yet.</p>
        )}
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => setDialog("buy")} disabled={!portfolio.data}>
            Buy
          </button>
          {position && (
            <button type="button" className="btn btn-ghost" onClick={() => setDialog("sell")}>
              Sell
            </button>
          )}
        </div>
      </section>

      {dialog && portfolio.data && (
        <OrderDialog
          side={dialog}
          ticker={data.ticker}
          name={data.name}
          marketPrice={data.price}
          available={dialog === "buy" ? portfolio.data.cash.available : (position?.availableQuantity ?? 0)}
          onClose={() => setDialog(null)}
          onPlaced={() => {
            setDialog(null);
            portfolio.reload();
          }}
        />
      )}
    </div>
  );
}
