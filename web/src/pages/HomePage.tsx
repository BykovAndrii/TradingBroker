import { Link } from "react-router";
import type { Portfolio } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { CourseBlock } from "../components/CourseBlock";
import { money, signedMoney, trend } from "../lib/format";
import { useApi } from "../lib/useApi";

const PRACTICE = [
  { title: "Forms and validation", text: "Log in, sign up, change your password, see field errors from the server." },
  { title: "Tables", text: "Sort by column, filter, search with suggestions, page through results." },
  { title: "Dialogs and notifications", text: "Order dialog with live totals, confirmations, toasts, tooltips." },
  { title: "Dates and files", text: "A custom calendar, native date fields, CSV download, file upload." },
  { title: "The API underneath", text: "Every screen uses a documented REST API you can test on its own." },
];

export function HomePage() {
  const { user } = useAuth();
  return (
    <div className="home">
      <section className="hero">
        <h1>Practise test automation on a broker that isn’t real</h1>
        <p className="lead">
          Made-up stocks and made-up money, but real tables, forms, dialogs and an honest API behind them. Every account
          gets its own sandbox with 10,000.00 to trade.
        </p>
        {user ? (
          <AccountSummary />
        ) : (
          <div className="hero-actions">
            <Link to="/register" className="btn btn-primary btn-large">
              Create a free account
            </Link>
            <Link to="/login" className="btn btn-ghost btn-large">
              Log in
            </Link>
          </div>
        )}
      </section>

      <div className="home-columns">
        <section aria-labelledby="practice-title">
          <h2 id="practice-title">What you can practise</h2>
          <dl className="practice-list">
            {PRACTICE.map((item) => (
              <div key={item.title}>
                <dt>{item.title}</dt>
                <dd>{item.text}</dd>
              </div>
            ))}
          </dl>
          <p>
            Start with the <Link to="/rules">rules</Link>: they explain every calculation and error you will see. The
            API has its own documentation at <a href="/api/docs">/api/docs</a>.
          </p>
        </section>

        <section aria-labelledby="demo-title">
          <h2 id="demo-title">Shared demo accounts</h2>
          <p>Anyone can use these, so their data changes all the time. For stable tests, register your own account.</p>
          <table className="table table-compact">
            <thead>
              <tr>
                <th scope="col">Email</th>
                <th scope="col">Password</th>
                <th scope="col">Role</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>client@test.local</td>
                <td>Password1!</td>
                <td>Client</td>
              </tr>
              <tr>
                <td>admin@test.local</td>
                <td>Password1!</td>
                <td>Admin</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <CourseBlock placement="home" />
    </div>
  );
}

function AccountSummary() {
  const { data } = useApi<Portfolio>("/portfolio");
  return (
    <div className="hero-account">
      {data && (
        <dl className="figures" data-testid="home-summary">
          <div>
            <dt>Available cash</dt>
            <dd>{money(data.cash.available)}</dd>
          </div>
          <div>
            <dt>Equity</dt>
            <dd>{money(data.totals.equity)}</dd>
          </div>
          <div>
            <dt>Profit</dt>
            <dd className={`trend-${trend(data.totals.profit)}`}>{signedMoney(data.totals.profit)}</dd>
          </div>
        </dl>
      )}
      <div className="hero-actions">
        <Link to="/market" className="btn btn-primary btn-large">
          Go to the market
        </Link>
        <Link to="/portfolio" className="btn btn-ghost btn-large">
          Open portfolio
        </Link>
      </div>
    </div>
  );
}
