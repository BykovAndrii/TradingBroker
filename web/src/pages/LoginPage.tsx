// Login form. Markup on purpose: proper labels and roles, no test ids.
// Locate everything with getByLabel / getByRole.

import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { ApiError, errorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";

const REASONS: Record<string, string> = {
  expired: "Your session has ended. Log in again.",
  blocked: "Your account is blocked by an administrator.",
  logout: "You have logged out.",
};

// Only local paths: ?next=https://evil.example must not redirect away
const safeNext = (next: string | null) => (next && next.startsWith("/") && !next.startsWith("//") ? next : "/market");

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const next = safeNext(params.get("next"));
  if (user && !submitting) return <Navigate to={next} replace />;

  const reason = params.get("reason");
  const notice = reason ? REASONS[reason] : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (!email.trim()) found.email = "Enter your email.";
    if (!password) found.password = "Enter your password.";
    setErrors(found);
    setFormError("");
    if (found.email || found.password) return;

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(next, { replace: true });
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") setFormError("Wrong email or password.");
      else if (error instanceof ApiError && error.code === "USER_BLOCKED") setFormError("Your account is blocked. Contact the administrator.");
      else setFormError(errorMessage(error));
    }
  };

  return (
    <div className="auth-page">
      <h1>Log in</h1>
      {notice && !formError && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <form className="form" onSubmit={submit} noValidate aria-label="Log in">
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "login-email-error" : undefined}
          />
          {errors.email && (
            <p className="field-error" id="login-email-error">
              {errors.email}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <div className="input-with-button">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? "login-password-error" : undefined}
            />
            <button type="button" className="btn btn-ghost" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {errors.password && (
            <p className="field-error" id="login-password-error">
              {errors.password}
            </p>
          )}
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? "Logging in…" : "Log in"}
        </button>
      </form>
      <p className="auth-switch">
        No account yet? <Link to="/register">Create one</Link>
      </p>
      <p className="hint">
        Demo client: client@test.local, password Password1!. It is shared with everyone; your own account is more
        predictable.
      </p>
    </div>
  );
}
