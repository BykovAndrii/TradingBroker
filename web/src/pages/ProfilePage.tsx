// Profile: display name, password change, documents (upload, download, delete with a native
// confirm), notification settings (checkboxes, radio buttons, multi-select).
//
// Testability: the password fields have no <label>, only placeholders, and their ids change
// on every page load. The file input is hidden behind a styled label.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, downloadFile, errorMessage, fieldErrors } from "../api/client";
import { CHANNELS, DIGESTS, type DocumentInfo, type Page, type Settings, type UserProfile } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Spinner } from "../components/Spinner";
import { useToast } from "../components/Toast";
import { dynamicId } from "../lib/dynamicId";
import { capitalize, date, fileSize } from "../lib/format";
import { useApi } from "../lib/useApi";

export function ProfilePage() {
  return (
    <div className="profile">
      <div className="page-header">
        <h1>Profile</h1>
      </div>
      <AccountSection />
      <PasswordSection />
      <DocumentsSection />
      <SettingsSection />
    </div>
  );
}

function AccountSection() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const updated = await api<UserProfile>("/me", { method: "PATCH", body: { name: name.trim() || null } });
      updateUser(updated);
      toast.success(updated.name ? "Name saved." : "Name removed.");
    } catch (saveError) {
      setError(fieldErrors(saveError).name ?? errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="account-title">
      <h2 id="account-title">Account</h2>
      <dl className="facts">
        <div>
          <dt>Email</dt>
          <dd data-testid="profile-email">{user?.email}</dd>
        </div>
        <div>
          <dt>Role</dt>
          <dd>{capitalize(user?.role ?? "")}</dd>
        </div>
        <div>
          <dt>Member since</dt>
          <dd>{user ? date(user.createdAt) : ""}</dd>
        </div>
      </dl>
      <form className="form form-row" onSubmit={save} noValidate>
        <div className="field">
          <label htmlFor="profile-name">Display name</label>
          <input id="profile-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
          {error && <p className="field-error">{error}</p>}
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          Save name
        </button>
      </form>
    </section>
  );
}

const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;

function PasswordSection() {
  const { user } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!current) found.currentPassword = "Enter your current password.";
    if (!PASSWORD_PATTERN.test(next)) found.newPassword = "Use 8 to 72 characters with a lowercase letter, an uppercase letter and a digit.";
    if (repeat !== next) found.repeat = "Passwords do not match.";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      await api("/me/password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      toast.success("Password changed. Your other sessions are logged out.");
      setCurrent("");
      setNext("");
      setRepeat("");
    } catch (error) {
      const byField = fieldErrors(error);
      setErrors(Object.keys(byField).length ? byField : { form: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="password-title">
      <h2 id="password-title">Change password</h2>
      <form className="form form-narrow" onSubmit={submit} noValidate>
        {/* Lets password managers know whose password this is */}
        <input type="email" name="username" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
        {errors.form && (
          <p className="form-error" role="alert">
            {errors.form}
          </p>
        )}
        <div className="field">
          <input
            id={dynamicId("current-password")}
            type="password"
            placeholder="Current password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          {errors.currentPassword && <p className="field-error">{errors.currentPassword}</p>}
        </div>
        <div className="field">
          <input
            id={dynamicId("new-password")}
            type="password"
            placeholder="New password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          {errors.newPassword && <p className="field-error">{errors.newPassword}</p>}
        </div>
        <div className="field">
          <input
            id={dynamicId("repeat-password")}
            type="password"
            placeholder="Repeat new password"
            autoComplete="new-password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
          />
          {errors.repeat && <p className="field-error">{errors.repeat}</p>}
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Changing…" : "Change password"}
        </button>
      </form>
    </section>
  );
}

function uploadErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "FILE_TOO_LARGE") return "The file is larger than 1 MB.";
    if (error.code === "UNSUPPORTED_MEDIA_TYPE") return "Only PDF, PNG, JPEG or TXT files are accepted, and the content must match the extension.";
    if (error.code === "UNPROCESSABLE") return "The file is empty.";
  }
  return errorMessage(error);
}

function DocumentsSection() {
  const toast = useToast();
  const { data, reload } = useApi<Page<DocumentInfo>>("/documents?size=100");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = async () => {
    if (!file) return;
    setError("");
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const doc = await api<DocumentInfo>("/documents", { method: "POST", form });
      toast.success(`${doc.filename} uploaded.`);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      reload();
    } catch (uploadError) {
      setError(uploadErrorText(uploadError));
    } finally {
      setUploading(false);
    }
  };

  const remove = async (doc: DocumentInfo) => {
    // Native browser dialog on purpose: tests have to handle page.on("dialog")
    if (!window.confirm(`Delete ${doc.filename}? This cannot be undone.`)) return;
    try {
      await api(`/documents/${doc.id}`, { method: "DELETE" });
      toast.success(`${doc.filename} deleted.`);
    } catch (deleteError) {
      toast.error(`${doc.filename} was not deleted: ${errorMessage(deleteError)}`);
    }
    reload();
  };

  const download = async (doc: DocumentInfo) => {
    try {
      await downloadFile(`/documents/${doc.id}/content`, "*/*", doc.filename);
    } catch (downloadError) {
      toast.error(`Download failed: ${errorMessage(downloadError)}`);
    }
  };

  return (
    <section className="panel" aria-labelledby="documents-title">
      <h2 id="documents-title">Documents</h2>
      <p className="muted">PDF, PNG, JPEG or TXT, up to 1 MB each, up to 20 files.</p>
      <div className="upload">
        <input
          ref={inputRef}
          id="document-file"
          className="visually-hidden"
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.txt"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setError("");
          }}
        />
        <label htmlFor="document-file" className="btn btn-ghost">
          Choose file
        </label>
        <span className="upload-name" data-testid="selected-file">
          {file ? `${file.name} (${fileSize(file.size)})` : "No file chosen"}
        </span>
        <button type="button" className="btn btn-primary" disabled={!file || uploading} onClick={() => void upload()}>
          {uploading ? "Uploading…" : "Upload"}
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {!data && <Spinner label="Loading documents" />}
      {data && data.items.length === 0 && <p className="muted">No documents yet.</p>}
      {data && data.items.length > 0 && (
        <table className="table table-compact">
          <caption className="visually-hidden">Your documents</caption>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col" className="num">
                Size
              </th>
              <th scope="col">Uploaded</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((doc) => (
              <tr key={doc.id}>
                <td>{doc.filename}</td>
                <td className="num">{fileSize(doc.size)}</td>
                <td>{date(doc.createdAt)}</td>
                <td className="row-actions">
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void download(doc)}>
                    Download
                  </button>
                  <button type="button" className="btn btn-small btn-danger-ghost" onClick={() => void remove(doc)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const CHANNEL_LABELS: Record<(typeof CHANNELS)[number], string> = { email: "Email", sms: "SMS", push: "Push notifications" };

function SettingsSection() {
  const toast = useToast();
  const { data } = useApi<Settings>("/me/settings");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setSettings(data);
  }, [data]);

  if (!settings) {
    return (
      <section className="panel" aria-labelledby="settings-title">
        <h2 id="settings-title">Notifications</h2>
        <Spinner label="Loading settings" />
      </section>
    );
  }

  const change = (patch: Partial<Settings>) => setSettings({ ...settings, ...patch });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      setSettings(await api<Settings>("/me/settings", { method: "PUT", body: settings }));
      toast.success("Settings saved.");
    } catch (error) {
      toast.error(`Settings were not saved: ${errorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="settings-title">
      <h2 id="settings-title">Notifications</h2>
      <form className="form" onSubmit={save} data-testid="settings-form">
        <div className="checkbox-group">
          <label className="checkbox">
            <input type="checkbox" checked={settings.emailNotifications} onChange={(event) => change({ emailNotifications: event.target.checked })} />
            Email notifications
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={settings.orderUpdates} onChange={(event) => change({ orderUpdates: event.target.checked })} />
            Order updates
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={settings.newsletter} onChange={(event) => change({ newsletter: event.target.checked })} />
            Newsletter
          </label>
        </div>

        <fieldset className="radio-group">
          <legend>Digest</legend>
          {DIGESTS.map((digest) => (
            <label key={digest} className="radio">
              <input type="radio" name="digest" value={digest} checked={settings.digest === digest} onChange={() => change({ digest })} />
              {digest === "none" ? "No digest" : capitalize(digest)}
            </label>
          ))}
        </fieldset>

        <div className="field">
          <label htmlFor="settings-channels">Channels</label>
          <select
            id="settings-channels"
            className="select select-multiple"
            multiple
            size={3}
            value={settings.channels}
            onChange={(event) =>
              change({ channels: Array.from(event.target.selectedOptions, (option) => option.value as Settings["channels"][number]) })
            }
          >
            {CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {CHANNEL_LABELS[channel]}
              </option>
            ))}
          </select>
          <p className="hint">Hold Ctrl (Cmd on a Mac) to choose several.</p>
        </div>

        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving…" : "Save settings"}
        </button>
      </form>
    </section>
  );
}
