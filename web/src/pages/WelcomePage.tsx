// Shown once, right after registration.

import { Link } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { CourseBlock } from "../components/CourseBlock";

export function WelcomePage() {
  const { user } = useAuth();
  return (
    <div className="welcome">
      <h1>Your sandbox is ready</h1>
      <p className="lead">
        {user?.name ? `${user.name}, you` : "You"} have 10,000.00 of made-up money and no positions yet. Your data is
        yours alone: other people’s tests cannot change it.
      </p>
      <ol className="steps">
        <li>
          <strong>Read the rules.</strong> Commission, order statuses and every error code are on the{" "}
          <Link to="/rules">Rules</Link> page.
        </li>
        <li>
          <strong>Place a first order.</strong> Open the <Link to="/market">Market</Link>, pick a stock and buy a few
          shares.
        </li>
        <li>
          <strong>Start over whenever you like.</strong> <code>POST /api/test/reset</code> returns your account to the
          starting state. Details are in the <a href="/api/docs">API docs</a>.
        </li>
      </ol>
      <CourseBlock placement="welcome" />
    </div>
  );
}
