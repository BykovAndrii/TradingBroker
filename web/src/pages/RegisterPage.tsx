// Sign-up form. Markup on purpose: every input has a data-testid,
// and the password rules update live while you type.

import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { ApiError, errorMessage, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";

const PASSWORD_RULES = [
  { id: "length", text: "8 to 72 characters", test: (value: string) => value.length >= 8 && value.length <= 72 },
  { id: "lower", text: "A lowercase letter", test: (value: string) => /[a-z]/.test(value) },
  { id: "upper", text: "An uppercase letter", test: (value: string) => /[A-Z]/.test(value) },
  { id: "digit", text: "A digit", test: (value: string) => /\d/.test(value) },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Errors {
  name?: string;
  email?: string;
  password?: string;
  confirm?: string;
  terms?: string;
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user && !submitting) return <Navigate to="/market" replace />;

  const validate = (): Errors => {
    const found: Errors = {};
    if (name.trim().length > 100) found.name = "Name must be at most 100 characters.";
    if (!email.trim()) found.email = "Enter your email.";
    else if (!EMAIL_PATTERN.test(email.trim())) found.email = "Enter an email like name@example.com.";
    if (!password) found.password = "Enter a password.";
    else if (!PASSWORD_RULES.every((rule) => rule.test(password))) found.password = "The password does not meet the rules below.";
    if (confirm !== password) found.confirm = "Passwords do not match.";
    if (!terms) found.terms = "Confirm that you understand this is a training app.";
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
      await register({ email: email.trim(), password, ...(name.trim() ? { name: name.trim() } : {}) });
      navigate("/welcome", { replace: true });
    } catch (error) {
      setSubmitting(false);
      if (error instanceof ApiError && error.code === "EMAIL_TAKEN") {
        setErrors({ email: "This email is already registered. Log in instead." });
        return;
      }
      setErrors(fieldErrors(error));
      setFormError(errorMessage(error));
    }
  };

  return (
    <div className="auth-page">
      <h1>Create an account</h1>
      <p className="muted">You get your own sandbox with 10,000.00 of made-up money. Nobody else’s tests touch it.</p>
      <form className="form" onSubmit={submit} noValidate data-testid="register-form">
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="field">
          <label htmlFor="register-name">
            Name <span className="optional">(optional)</span>
          </label>
          <input id="register-name" data-testid="register-name" autoComplete="nickname" value={name} onChange={(event) => setName(event.target.value)} />
          {errors.name && <p className="field-error">{errors.name}</p>}
        </div>
        <div className="field">
          <label htmlFor="register-email">Email</label>
          <input
            id="register-email"
            data-testid="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={errors.email ? true : undefined}
          />
          {errors.email && (
            <p className="field-error" data-testid="register-email-error">
              {errors.email}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="register-password">Password</label>
          <input
            id="register-password"
            data-testid="register-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby="password-rules"
          />
          {errors.password && <p className="field-error">{errors.password}</p>}
          <ul className="password-rules" id="password-rules" data-testid="password-rules">
            {PASSWORD_RULES.map((rule) => {
              const met = rule.test(password);
              return (
                <li key={rule.id} data-rule={rule.id} data-met={met}>
                  {rule.text}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="field">
          <label htmlFor="register-confirm">Repeat password</label>
          <input
            id="register-confirm"
            data-testid="register-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            aria-invalid={errors.confirm ? true : undefined}
          />
          {errors.confirm && <p className="field-error">{errors.confirm}</p>}
        </div>
        <div className="field">
          <label className="checkbox">
            <input type="checkbox" data-testid="register-terms" checked={terms} onChange={(event) => setTerms(event.target.checked)} />
            I understand this is a training app: the stocks and money are made up
          </label>
          {errors.terms && <p className="field-error">{errors.terms}</p>}
        </div>
        <button type="submit" className="btn btn-primary btn-block" data-testid="register-submit" disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className="auth-switch">
        Already registered? <Link to="/login">Log in</Link>
      </p>
    </div>
  );
}
