// Who is logged in. On start it checks the stored session with GET /me;
// when the API reports the session is gone (logout elsewhere, block, expiry) it sends the user to /login.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api, onSessionEnded, sessionStore } from "../api/client";
import type { AuthResponse, UserProfile } from "../api/types";

interface AuthState {
  user: UserProfile | null;
  ready: boolean; // false while the stored session is being checked
  login(email: string, password: string): Promise<UserProfile>;
  register(input: { email: string; password: string; name?: string }): Promise<UserProfile>;
  logout(): Promise<void>;
  updateUser(user: UserProfile): void; // after the profile was changed
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [ready, setReady] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!sessionStore.read()) {
      setReady(true);
      return;
    }
    api<UserProfile>("/me")
      .then(setUser)
      .catch(() => sessionStore.clear())
      .finally(() => setReady(true));
  }, []);

  // A session that died while the app was closed is dropped quietly: a returning visitor on a
  // public page stays there. Protected pages send them to /login on their own.
  const readyRef = useRef(false);
  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  useEffect(
    () =>
      onSessionEnded((reason) => {
        setUser(null);
        if (readyRef.current) navigate(`/login?reason=${reason}`, { replace: true });
      }),
    [navigate],
  );

  const start = useCallback((auth: AuthResponse) => {
    sessionStore.save(auth);
    setUser(auth.user);
    return auth.user;
  }, []);

  const login = useCallback(
    async (email: string, password: string) =>
      start(await api<AuthResponse>("/auth/login", { method: "POST", body: { email, password }, auth: false })),
    [start],
  );

  const register = useCallback(
    async (input: { email: string; password: string; name?: string }) =>
      start(await api<AuthResponse>("/auth/register", { method: "POST", body: input, auth: false })),
    [start],
  );

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // The session may already be closed: logging out locally is enough
    }
    sessionStore.clear();
    setUser(null);
    navigate("/login?reason=logout", { replace: true });
  }, [navigate]);

  const value = useMemo(
    () => ({ user, ready, login, register, logout, updateUser: setUser }),
    [user, ready, login, register, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
