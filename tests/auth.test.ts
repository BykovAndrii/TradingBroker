import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { call, login, newUser, seed } from "./helpers.js";

describe("auth: register", () => {
  it("201 with tokens, Location and profile", async () => {
    const email = `Reg.${randomUUID()}@Example.com`;
    const res = await call("POST", "/auth/register", { body: { email, password: "Password1!", name: "Jane" } });
    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toBe("/api/v1/me");
    expect(res.body).toMatchObject({ tokenType: "Bearer", expiresIn: 900, user: { email: email.toLowerCase(), role: "client" } });
    expect(res.body.accessToken.split(".")).toHaveLength(3);
  });

  it("409 EMAIL_TAKEN for a duplicate, case-insensitive", async () => {
    const user = await newUser();
    const res = await call("POST", "/auth/register", { body: { email: user.email.toUpperCase(), password: "Password1!" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_TAKEN");
  });

  it("422 for a weak password and a bad email, 400 for a missing field", async () => {
    const weak = await call("POST", "/auth/register", { body: { email: `${randomUUID()}@x.com`, password: "password" } });
    expect(weak.status).toBe(422);
    expect(weak.body.details[0]).toMatchObject({ field: "password" });

    const badEmail = await call("POST", "/auth/register", { body: { email: "not-an-email", password: "Password1!" } });
    expect(badEmail.status).toBe(422);
    expect(badEmail.body.details[0]).toMatchObject({ field: "email", issue: "invalid_format" });

    const missing = await call("POST", "/auth/register", { body: { email: `${randomUUID()}@x.com` } });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: "VALIDATION_ERROR", details: [{ field: "password", issue: "required" }] });
  });
});

describe("auth: login, refresh, logout", () => {
  it("401 INVALID_CREDENTIALS for wrong password and for unknown email", async () => {
    const user = await newUser();
    const wrong = await call("POST", "/auth/login", { body: { email: user.email, password: "Wrong1234" } });
    const unknown = await call("POST", "/auth/login", { body: { email: `${randomUUID()}@x.com`, password: "Wrong1234" } });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.code).toBe("INVALID_CREDENTIALS");
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it("refresh rotates the token: the old refresh token stops working", async () => {
    const user = await newUser();
    const first = await call("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(user.refreshToken);

    const reused = await call("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    expect(reused.status).toBe(401);
    expect(reused.body.code).toBe("REFRESH_TOKEN_INVALID");

    const me = await call("GET", "/me", { token: first.body.accessToken });
    expect(me.status).toBe(200);
  });

  it("logout kills both tokens of the session", async () => {
    const user = await newUser();
    expect((await call("POST", "/auth/logout", { token: user.token })).status).toBe(204);

    const me = await call("GET", "/me", { token: user.token });
    expect(me.status).toBe(401);
    expect(me.body.code).toBe("SESSION_REVOKED");

    const refresh = await call("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } });
    expect(refresh.status).toBe(401);
  });
});

describe("auth: bad tokens", () => {
  it("401 TOKEN_MISSING without header, with WWW-Authenticate", async () => {
    const res = await call("GET", "/me");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("TOKEN_MISSING");
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
  });

  it("401 TOKEN_EXPIRED for an expired token", async () => {
    const user = await newUser();
    const expired = await call("POST", "/api/test/expired-token", { token: user.token });
    const res = await call("GET", "/me", { token: expired.body.accessToken });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("TOKEN_EXPIRED");
  });

  it("401 TOKEN_INVALID for a tampered signature, alg=none and garbage", async () => {
    const user = await newUser();
    const [header, payload, signature] = user.token.split(".");
    const tampered = `${header}.${payload}.${signature!.slice(0, -2)}xx`;
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${payload}.`;
    for (const token of [tampered, none, "garbage"]) {
      const res = await call("GET", "/me", { token });
      expect(res.status, token).toBe(401);
      expect(res.body.code).toBe("TOKEN_INVALID");
    }
  });

  it("403 USER_BLOCKED on login of a blocked user", async () => {
    const owner = await newUser();
    const seeded = await seed(owner.token, "blocked-user");
    expect(seeded.status).toBe(200);
    const res = await call("POST", "/auth/login", { body: { email: seeded.body.account.email, password: "Password1!" } });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("USER_BLOCKED");
  });
});

describe("profile and settings", () => {
  it("PUT requires every field, PATCH changes only what is sent", async () => {
    const user = await newUser();
    const partialPut = await call("PUT", "/me/settings", { token: user.token, body: { digest: "daily" } });
    expect(partialPut.status).toBe(400);

    const patch = await call("PATCH", "/me/settings", { token: user.token, body: { digest: "daily" } });
    expect(patch.status).toBe(200);
    expect(patch.body).toMatchObject({ digest: "daily", emailNotifications: true, channels: ["email"] });

    const full = { emailNotifications: false, orderUpdates: false, newsletter: true, digest: "none", channels: ["sms", "push"] };
    const put = await call("PUT", "/me/settings", { token: user.token, body: full });
    expect(put.status).toBe(200);
    expect(put.body).toEqual(full);

    const dup = await call("PATCH", "/me/settings", { token: user.token, body: { channels: ["sms", "sms"] } });
    expect(dup.status).toBe(422);
  });

  it("password change keeps the current session and closes the others", async () => {
    const user = await newUser();
    const otherSession = await login(user.email);
    const res = await call("POST", "/me/password", {
      token: user.token,
      body: { currentPassword: user.password, newPassword: "NewPassword2" },
    });
    expect(res.status).toBe(204);
    expect((await call("GET", "/me", { token: user.token })).status).toBe(200);
    expect((await call("GET", "/me", { token: otherSession })).status).toBe(401);
    expect(await login(user.email, "NewPassword2")).toBeTruthy();
  });
});
