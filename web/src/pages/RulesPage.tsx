// Rules in plain English: everything needed to write test cases, no investing knowledge required.
// The business rules come from GET /api/v1/rules, the same text the API publishes.
// Plain semantic HTML on purpose: this page is also given to an AI agent as context.

import { Link } from "react-router";
import { errorMessage } from "../api/client";
import type { Rule } from "../api/types";
import { CourseBlock } from "../components/CourseBlock";
import { Spinner } from "../components/Spinner";
import { useApi } from "../lib/useApi";

export function RulesPage() {
  const { data, error } = useApi<{ rules: Rule[] }>("/rules");

  return (
    <div className="rules">
      <article className="prose">
        <h1>Rules</h1>
        <p className="lead">
          Everything you need to write test cases for this app. You do not need to know anything about investing: every
          calculation and every error you can meet is described here.
        </p>

        <section aria-labelledby="business-rules">
          <h2 id="business-rules">Business rules</h2>
          {error !== undefined && (
            <p className="form-error" role="alert">
              The rules could not be loaded: {errorMessage(error)}
            </p>
          )}
          {!data && error === undefined && <Spinner label="Loading rules" />}
          {data && (
            <ol className="rule-list" data-testid="business-rules">
              {data.rules.map((rule) => (
                <li key={rule.id} id={`rule-${rule.id}`}>
                  <h3>{rule.title}</h3>
                  <p>{rule.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="examples">
          <h2 id="examples">Worked examples</h2>
          <table className="table table-compact">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col" className="num">
                  Commission
                </th>
                <th scope="col" className="num">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Buy 10 BYTW at 152.40</td>
                <td className="num">1,524.00</td>
                <td className="num">7.62 (0.5%)</td>
                <td className="num">1,531.62 to pay</td>
              </tr>
              <tr>
                <td>Buy 1 GRWH at 8.90</td>
                <td className="num">8.90</td>
                <td className="num">1.00 (0.5% is 0.04, the minimum applies)</td>
                <td className="num">9.90 to pay</td>
              </tr>
              <tr>
                <td>Sell 10 BYTW at 152.40</td>
                <td className="num">1,524.00</td>
                <td className="num">7.62</td>
                <td className="num">1,516.38 to receive</td>
              </tr>
            </tbody>
          </table>
          <p>
            Average price: you hold 10 shares bought at 100.00 and buy 5 more at 130.00. The new average is (10 × 100.00
            + 5 × 130.00) / 15 = 110.00. Selling does not change the average price.
          </p>
        </section>

        <section aria-labelledby="statuses">
          <h2 id="statuses">Order statuses</h2>
          <table className="table table-compact">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">What it means</th>
                <th scope="col">Can be cancelled</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>New</td>
                <td>A limit order waiting for its price. The money (buy) or shares (sell) for it are reserved.</td>
                <td>Yes</td>
              </tr>
              <tr>
                <td>Filled</td>
                <td>Executed. Your cash and position have changed.</td>
                <td>No</td>
              </tr>
              <tr>
                <td>Cancelled</td>
                <td>You cancelled it while it was New. The reserve was released.</td>
                <td>No</td>
              </tr>
              <tr>
                <td>Rejected</td>
                <td>Created but never executed: there was not enough cash (rule 2).</td>
                <td>No</td>
              </tr>
            </tbody>
          </table>
          <p>
            A market order (no limit price) is filled at once. A limit order is filled at once if the price is already
            good enough; otherwise it stays New until an admin of your sandbox changes the price.
          </p>
        </section>

        <section aria-labelledby="not-enough">
          <h2 id="not-enough">Not enough cash and not enough shares behave differently</h2>
          <p>
            <strong>Buying without enough cash</strong> is a business result, not an error. The order is created (HTTP
            201) with status Rejected and reason INSUFFICIENT_FUNDS. It appears in your orders, and the app shows a
            notification.
          </p>
          <p>
            <strong>Selling more shares than you have available</strong> is refused. The API answers 409
            INSUFFICIENT_POSITION and no order is created. The app shows the error inside the order dialog.
          </p>
          <p>
            The difference is deliberate. Real systems are often inconsistent like this, and a tester has to read the
            rules instead of guessing.
          </p>
        </section>

        <section aria-labelledby="errors">
          <h2 id="errors">How the API reports errors</h2>
          <p>
            Every error has the same shape: <code>{`{ "code": "...", "message": "...", "details": [...] }`}</code>. The
            code is stable and is what a test should check.
          </p>
          <table className="table table-compact">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">When</th>
                <th scope="col">Example</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>400</td>
                <td>The request does not fit the schema: malformed JSON, a missing field, a wrong type, an unknown value, a bad query parameter.</td>
                <td>
                  <code>"quantity": "ten"</code>, <code>"side": "hold"</code>
                </td>
              </tr>
              <tr>
                <td>422</td>
                <td>The shape is right, but a value breaks a rule.</td>
                <td>
                  <code>"quantity": 0</code> or <code>1.5</code>, an unknown ticker, a weak password
                </td>
              </tr>
              <tr>
                <td>401</td>
                <td>No token, a broken or expired token, or a session closed by logout.</td>
                <td>TOKEN_EXPIRED, SESSION_REVOKED</td>
              </tr>
              <tr>
                <td>403</td>
                <td>Logged in, but not allowed: a blocked user, a client calling an admin endpoint, someone else’s order.</td>
                <td>USER_BLOCKED, NOT_OWNER</td>
              </tr>
              <tr>
                <td>404</td>
                <td>The thing does not exist.</td>
                <td>ORDER_NOT_FOUND</td>
              </tr>
              <tr>
                <td>409</td>
                <td>The request conflicts with the current state.</td>
                <td>Cancelling a filled order, an 11th active order</td>
              </tr>
              <tr>
                <td>429</td>
                <td>Too many requests. Wait for the number of seconds in Retry-After.</td>
                <td>RATE_LIMITED</td>
              </tr>
            </tbody>
          </table>
          <p>
            The full list of codes is in the <a href="/api/docs">API documentation</a>.
          </p>
        </section>

        <section aria-labelledby="sandbox">
          <h2 id="sandbox">Your sandbox and test data</h2>
          <ul>
            <li>Every account gets its own sandbox and starts with 10,000.00. Other people’s tests cannot change your data.</li>
            <li>
              <code>POST /api/test/reset</code> returns your account to the starting state. Add <code>?scope=sandbox</code>{" "}
              to also reset prices and accounts created by seeds.
            </li>
            <li>
              <code>POST /api/test/seed?scenario=…</code> prepares data in one call: empty-portfolio, with-positions,
              zero-balance, ten-active-orders, blocked-user, admin-user.
            </li>
            <li>
              The demo accounts on the <Link to="/">home page</Link> are shared by everyone, so their data changes
              without warning.
            </li>
            <li>Dates and times are shown in UTC, the same as in the API.</li>
          </ul>
        </section>
      </article>

      <CourseBlock placement="rules" />
    </div>
  );
}
