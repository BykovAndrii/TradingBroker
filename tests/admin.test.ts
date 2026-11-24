import { describe, expect, it } from "vitest";
import { buy, call, login, newUser, seed } from "./helpers.js";

async function sandboxWithAdmin() {
  const owner = await newUser();
  const admin = (await seed(owner.token, "admin-user")).body.account;
  return { owner, adminToken: await login(admin.email) };
}

describe("admin access", () => {
  it("client -> 403 FORBIDDEN on admin endpoints", async () => {
    const user = await newUser();
    const res = await call("GET", "/admin/users", { token: user.token });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
    expect((await call("PATCH", "/admin/instruments/BYTW", { token: user.token, body: { price: 1 } })).status).toBe(403);
  });

  it("admin sees only users of own sandbox", async () => {
    const { owner, adminToken } = await sandboxWithAdmin();
    const stranger = await newUser();
    const res = await call("GET", "/admin/users", { token: adminToken });
    expect(res.status).toBe(200);
    const emails = res.body.items.map((u: { email: string }) => u.email);
    expect(emails).toContain(owner.email);
    expect(emails).not.toContain(stranger.email);
    expect((await call("GET", `/admin/users/${stranger.id}`, { token: adminToken })).status).toBe(404);
  });
});

describe("blocking", () => {
  it("block closes sessions and stops login; unblock restores it; both idempotent", async () => {
    const { owner, adminToken } = await sandboxWithAdmin();
    const blocked = await call("POST", `/admin/users/${owner.id}/block`, { token: adminToken });
    expect(blocked.body).toMatchObject({ status: "blocked" });
    expect((await call("POST", `/admin/users/${owner.id}/block`, { token: adminToken })).status).toBe(200);

    expect((await call("GET", "/me", { token: owner.token })).status).toBe(401);
    const loginRes = await call("POST", "/auth/login", { body: { email: owner.email, password: owner.password } });
    expect(loginRes.status).toBe(403);
    expect(loginRes.body.code).toBe("USER_BLOCKED");

    expect((await call("POST", `/admin/users/${owner.id}/unblock`, { token: adminToken })).body.status).toBe("active");
    expect(await login(owner.email)).toBeTruthy();
  });

  it("409 CANNOT_BLOCK_ADMIN", async () => {
    const { adminToken } = await sandboxWithAdmin();
    const me = (await call("GET", "/me", { token: adminToken })).body;
    const res = await call("POST", `/admin/users/${me.id}/block`, { token: adminToken });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CANNOT_BLOCK_ADMIN");
  });

  it("filters users by status", async () => {
    const { owner, adminToken } = await sandboxWithAdmin();
    await seed(owner.token, "blocked-user");
    const res = await call("GET", "/admin/users?status=blocked", { token: adminToken });
    expect(res.body.totalItems).toBe(1);
  });
});

describe("price changes", () => {
  it("changes the price only in own sandbox and fills marketable limit orders", async () => {
    const { owner, adminToken } = await sandboxWithAdmin();
    const stranger = await newUser();
    const resting = await buy(owner.token, "BYTW", 2, 140);
    expect(resting.body.status).toBe("new");

    const change = await call("PATCH", "/admin/instruments/bytw", { token: adminToken, body: { price: 139.5 } });
    expect(change.status).toBe(200);
    expect(change.body.instrument).toMatchObject({ ticker: "BYTW", price: 139.5 });
    expect(change.body.filledOrders).toEqual([resting.body.id]);

    const order = await call("GET", `/orders/${resting.body.id}`, { token: owner.token });
    expect(order.body).toMatchObject({ status: "filled", price: 139.5, amount: 279, commission: 1.4 });
    expect((await call("GET", "/instruments/BYTW", { token: owner.token })).body.price).toBe(139.5);
    expect((await call("GET", "/instruments/BYTW", { token: stranger.token })).body.price).toBe(152.4);
    expect((await call("GET", "/portfolio", { token: owner.token })).body.cash).toEqual({ balance: 9719.6, reserved: 0, available: 9719.6 });
  });

  it("422 for a price below 1.00 or with 3 decimals, 404 for unknown ticker", async () => {
    const { adminToken } = await sandboxWithAdmin();
    expect((await call("PATCH", "/admin/instruments/BYTW", { token: adminToken, body: { price: 0.5 } })).status).toBe(422);
    expect((await call("PATCH", "/admin/instruments/BYTW", { token: adminToken, body: { price: 10.123 } })).status).toBe(422);
    expect((await call("PATCH", "/admin/instruments/NOPE", { token: adminToken, body: { price: 10 } })).status).toBe(404);
  });

  it("reset?scope=sandbox restores prices and removes seeded accounts", async () => {
    const { owner, adminToken } = await sandboxWithAdmin();
    await call("PATCH", "/admin/instruments/BYTW", { token: adminToken, body: { price: 99 } });
    const reset = await call("POST", "/api/test/reset?scope=sandbox", { token: owner.token });
    expect(reset.status).toBe(200);
    expect((await call("GET", "/instruments/BYTW", { token: owner.token })).body.price).toBe(152.4);
    expect((await call("GET", "/admin/users", { token: adminToken })).status).toBe(401); // seeded admin is gone
  });
});
