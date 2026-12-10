// Frame of every page: training banner, top bar with navigation, content, footer.

import { Link, NavLink, Outlet } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { AUTHOR } from "../lib/course";
import { TrainingBanner } from "./TrainingBanner";

export function Layout() {
  const { user, ready, logout } = useAuth();

  return (
    <div className="app">
      <TrainingBanner />
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="Broker Sandbox home">
            <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
              <rect width="32" height="32" rx="7" fill="currentColor" opacity="0.14" />
              <path d="M6 22l6-7 5 4 9-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Broker Sandbox</span>
          </Link>

          <nav className="main-nav" aria-label="Main">
            {user && (
              <>
                <NavLink to="/market">Market</NavLink>
                <NavLink to="/portfolio">Portfolio</NavLink>
                <NavLink to="/orders">Orders</NavLink>
                <NavLink to="/history">History</NavLink>
              </>
            )}
            <NavLink to="/rules">Rules</NavLink>
            <NavLink to="/learn" data-analytics="course-link" data-placement="menu">
              Learn
            </NavLink>
          </nav>

          <div className="account-nav">
            {ready && user && (
              <>
                <NavLink to="/profile" className="account-link" data-testid="account-link">
                  {user.name ?? user.email}
                </NavLink>
                <button type="button" className="btn btn-on-dark" onClick={() => void logout()}>
                  Log out
                </button>
              </>
            )}
            {ready && !user && (
              <>
                <NavLink to="/login" className="account-link">
                  Log in
                </NavLink>
                <Link to="/register" className="btn btn-on-dark">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="page" id="main">
        <Outlet />
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <p>
            Broker Sandbox is a training app by{" "}
            <a href={AUTHOR.linkedIn} target="_blank" rel="noopener">
              {AUTHOR.name}
            </a>
            . Nothing here is real money or real stocks.
          </p>
          <ul className="footer-links">
            <li>
              <a href="/api/docs">API docs</a>
            </li>
            <li>
              <Link to="/rules">Rules</Link>
            </li>
            <li>
              <Link to="/learn" data-analytics="course-link" data-placement="footer">
                Course
              </Link>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
