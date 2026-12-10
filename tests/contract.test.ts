// Contract checks: real responses must match the published JSON Schemas,
// and the OpenAPI document must be valid.

import SwaggerParser from "@apidevtools/swagger-parser";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";
import { beforeAll, describe, expect, it } from "vitest";
import { API, buy, call, newUser, seed, type TestUser } from "./helpers.js";

const ajv = new Ajv({ allErrors: true, strict: true });
addFormats.default(ajv);

async function expectMatches(schemaName: string, body: unknown) {
  const schema = (await call("GET", `/schemas/${schemaName}`)).body;
  const validate = ajv.getSchema(schema.$id) ?? ajv.compile(schema);
  const ok = validate(body);
  expect(validate.errors ?? [], `${schemaName}: ${JSON.stringify(validate.errors)}`).toEqual([]);
  expect(ok).toBe(true);
}

let user: TestUser;
beforeAll(async () => {
  user = await newUser();
  await seed(user.token, "with-positions");
});

describe("OpenAPI", () => {
  it("is a valid OpenAPI 3.0 document", async () => {
    const doc = (await call("GET", "/openapi.json")).body;
    await expect(SwaggerParser.validate(structuredClone(doc))).resolves.toBeTruthy();
    expect(doc.openapi).toBe("3.0.3");
  });

  it("every published schema is listed and reachable", async () => {
    const list = (await call("GET", "/schemas")).body.schemas as { name: string; url: string }[];
    expect(list.length).toBeGreaterThan(5);
    for (const item of list) {
      const res = await call("GET", item.url);
      expect(res.status, item.name).toBe(200);
      expect(res.body.$schema).toBe("http://json-schema.org/draft-07/schema#");
    }
    expect((await call("GET", "/schemas/Nope")).status).toBe(404);
  });
});

describe("responses match JSON Schemas", () => {
  it("AuthResponse, UserProfile, Settings", async () => {
    const login = await call("POST", "/auth/login", { body: { email: user.email, password: user.password } });
    await expectMatches("AuthResponse", login.body);
    await expectMatches("UserProfile", (await call("GET", "/me", { token: user.token })).body);
    await expectMatches("Settings", (await call("GET", "/me/settings", { token: user.token })).body);
  });

  it("Instrument, InstrumentPage", async () => {
    await expectMatches("InstrumentPage", (await call("GET", "/instruments", { token: user.token })).body);
    await expectMatches("Instrument", (await call("GET", "/instruments/BYTW", { token: user.token })).body);
    await expectMatches("PriceHistory", (await call("GET", "/instruments/BYTW/history", { token: user.token })).body);
  });

  it("Order (filled, new, rejected, cancelled), OrderPage", async () => {
    await expectMatches("Order", (await buy(user.token, "GRWH", 1)).body);
    await expectMatches("Order", (await buy(user.token, "GRWH", 1, 1)).body);
    await expectMatches("Order", (await buy(user.token, "SHPC", 1000)).body);
    await expectMatches("OrderPage", (await call("GET", "/orders?size=100", { token: user.token })).body);
  });

  it("Portfolio, TransactionPage", async () => {
    await expectMatches("Portfolio", (await call("GET", "/portfolio", { token: user.token })).body);
    await expectMatches("TransactionPage", (await call("GET", "/transactions", { token: user.token })).body);
  });

  it("Document, DocumentPage", async () => {
    const form = new FormData();
    form.append("file", new Blob(["hello"]), "note.txt");
    const res = await fetch(`${API}/documents`, { method: "POST", headers: { Authorization: `Bearer ${user.token}` }, body: form });
    await expectMatches("Document", await res.json());
    await expectMatches("DocumentPage", (await call("GET", "/documents", { token: user.token })).body);
  });

  it("AdminUser, AdminUserPage", async () => {
    const admin = (await seed(user.token, "admin-user")).body.account;
    const login = await call("POST", "/auth/login", { body: { email: admin.email, password: admin.password } });
    const page = await call("GET", "/admin/users", { token: login.body.accessToken });
    await expectMatches("AdminUserPage", page.body);
    await expectMatches("AdminUser", page.body.items[0]);
  });

  it("Job: pending and done", async () => {
    const accepted = await call("POST", "/orders/bulk?delayMs=200", { token: user.token, body: { orders: [{ ticker: "GRWH", side: "buy", quantity: 1 }, { ticker: "NOPE", side: "buy", quantity: 1 }] } });
    await expectMatches("Job", accepted.body);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const done = await call("GET", accepted.headers.get("location")!, { token: user.token });
    expect(done.body.status).toBe("done");
    await expectMatches("Job", done.body);
  });

  it("Error, for several status codes", async () => {
    await expectMatches("Error", (await call("GET", "/me")).body);
    await expectMatches("Error", (await call("GET", "/instruments?page=0", { token: user.token })).body);
    await expectMatches("Error", (await call("GET", "/orders/999999999", { token: user.token })).body);
    await expectMatches("Error", (await call("GET", `${API}/nothing`)).body);
  });
});
