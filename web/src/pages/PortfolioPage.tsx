// Portfolio: cash, positions with profit and loss, totals, Sell.
//
// Testability: "Sell" is a clickable <div>, not a button (no role, no keyboard),
// and the totals are a table nested inside the footer of the positions table.

import { useState } from "react";
import { Link } from "react-router";
import { errorMessage } from "../api/client";
import type { Portfolio, Position } from "../api/types";
import { OrderDialog } from "../components/OrderDialog";
import { Spinner } from "../components/Spinner";
import { money, signedMoney, signedPercent, trend } from "../lib/format";
import { useApi } from "../lib/useApi";

export function PortfolioPage() {
  const { data, error, reload } = useApi<Portfolio>("/portfolio");
  const [selling, setSelling] = useState<Position | null>(null);

  if (error && !data) {
    return (
      <p className="form-error" role="alert">
        {errorMessage(error)}
      </p>
    );
  }
  if (!data) return <Spinner label="Loading portfolio" />;

  return (
    <div>
      <div className="page-header">
        <h1>Portfolio</h1>
      </div>

      <dl className="figures figures-wide" data-testid="cash-summary">
        <div>
          <dt>Balance</dt>
          <dd>{money(data.cash.balance)}</dd>
        </div>
        <div>
          <dt>Reserved by orders</dt>
          <dd>{money(data.cash.reserved)}</dd>
        </div>
        <div>
          <dt>Available cash</dt>
          <dd>{money(data.cash.available)}</dd>
        </div>
        <div>
          <dt>Equity</dt>
          <dd>{money(data.totals.equity)}</dd>
        </div>
      </dl>

      {data.positions.length === 0 ? (
        <div className="empty">
          <p>You have no positions yet. Buy something on the market and it will show up here.</p>
          <Link to="/market" className="btn btn-primary">
            Go to the market
          </Link>
        </div>
      ) : (
        <table className="table">
          <caption>Positions</caption>
          <thead>
            <tr>
              <th scope="col">Ticker</th>
              <th scope="col">Name</th>
              <th scope="col" className="num">
                Shares
              </th>
              <th scope="col" className="num">
                Available
              </th>
              <th scope="col" className="num">
                Average price
              </th>
              <th scope="col" className="num">
                Current price
              </th>
              <th scope="col" className="num">
                Market value
              </th>
              <th scope="col" className="num">
                Profit
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.positions.map((position) => (
              <tr key={position.ticker}>
                <td>
                  <Link to={`/market/${position.ticker}`} className="ticker">
                    {position.ticker}
                  </Link>
                </td>
                <td>{position.name}</td>
                <td className="num">{position.quantity}</td>
                <td className="num">{position.availableQuantity}</td>
                <td className="num">{money(position.averagePrice)}</td>
                <td className="num">{money(position.currentPrice)}</td>
                <td className="num">{money(position.marketValue)}</td>
                <td className={`num trend-${trend(position.profit)}`}>
                  {signedMoney(position.profit)}
                  <br />
                  <small>{signedPercent(position.profitPercent)}</small>
                </td>
                <td>
                  <div className="btn btn-small btn-ghost" onClick={() => setSelling(position)}>
                    Sell
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={9}>
                <table className="totals-table">
                  <tbody>
                    <tr>
                      <th>Cost basis</th>
                      <td>{money(data.totals.costBasis)}</td>
                      <th>Market value</th>
                      <td>{money(data.totals.marketValue)}</td>
                      <th>Total profit</th>
                      <td className={`trend-${trend(data.totals.profit)}`}>
                        {signedMoney(data.totals.profit)} ({signedPercent(data.totals.profitPercent)})
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tfoot>
        </table>
      )}

      {selling && (
        <OrderDialog
          side="sell"
          ticker={selling.ticker}
          name={selling.name}
          marketPrice={selling.currentPrice}
          available={selling.availableQuantity}
          onClose={() => setSelling(null)}
          onPlaced={() => {
            setSelling(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
