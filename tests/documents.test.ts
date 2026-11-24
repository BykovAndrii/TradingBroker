import { describe, expect, it } from "vitest";
import { API, call, newUser } from "./helpers.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ff1f0003030200ef9a0f600000000049454e44ae426082", "hex");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function upload(token: string, filename: string, content: Buffer, type?: string, field = "file") {
  const form = new FormData();
  form.append(field, new Blob([new Uint8Array(content)], type ? { type } : {}), filename);
  const res = await fetch(`${API}/documents`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

describe("POST /documents", () => {
  it("201 + Location for a PNG; download returns the same bytes", async () => {
    const user = await newUser();
    const res = await upload(user.token, "chart.png", PNG, "image/png");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ filename: "chart.png", mimeType: "image/png", size: PNG.length });
    expect(res.headers.get("location")).toBe(`/api/v1/documents/${res.body.id}`);

    const file = await fetch(`${API}/documents/${res.body.id}/content`, { headers: { Authorization: `Bearer ${user.token}` } });
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("content-disposition")).toContain("chart.png");
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("accepts PDF and TXT without a declared type, keeps a non-latin file name", async () => {
    const user = await newUser();
    expect((await upload(user.token, "statement.pdf", PDF)).status).toBe(201);
    const txt = await upload(user.token, "заметка.txt", Buffer.from("hello, мир"));
    expect(txt.status).toBe(201);
    expect(txt.body.filename).toBe("заметка.txt");
  });

  it("415 for a wrong type: exe, renamed file, mismatched declared type", async () => {
    const user = await newUser();
    for (const [name, content, type] of [
      ["virus.exe", Buffer.from("MZ..."), "application/octet-stream"],
      ["fake.pdf", Buffer.from("not a pdf"), "application/pdf"],
      ["chart.png", PNG, "application/pdf"],
    ] as const) {
      const res = await upload(user.token, name, content, type);
      expect(res.status, name).toBe(415);
      expect(res.body.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    }
  });

  it("413 FILE_TOO_LARGE above 1 MB", async () => {
    const user = await newUser();
    const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(1024 * 1024 + 10, 0x20)]);
    const res = await upload(user.token, "big.pdf", big);
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("FILE_TOO_LARGE");
  });

  it("415 for a JSON body, 400 for a wrong field name, 422 for an empty file", async () => {
    const user = await newUser();
    expect((await call("POST", "/documents", { token: user.token, body: { file: "x" } })).status).toBe(415);
    expect((await upload(user.token, "a.txt", Buffer.from("x"), "text/plain", "attachment")).status).toBe(400);
    expect((await upload(user.token, "empty.txt", Buffer.alloc(0), "text/plain")).status).toBe(422);
  });
});

describe("GET / DELETE /documents/{id}", () => {
  it("list, 403 for someone else's, delete -> 204 then 404", async () => {
    const owner = await newUser();
    const other = await newUser();
    const doc = (await upload(owner.token, "a.txt", Buffer.from("a"))).body;
    await upload(owner.token, "b.txt", Buffer.from("b"));

    const list = await call("GET", "/documents", { token: owner.token });
    expect(list.body.items.map((d: { filename: string }) => d.filename)).toEqual(["b.txt", "a.txt"]);

    expect((await call("GET", `/documents/${doc.id}`, { token: other.token })).status).toBe(403);
    expect((await call("DELETE", `/documents/${doc.id}`, { token: other.token })).status).toBe(403);
    expect((await call("DELETE", `/documents/${doc.id}`, { token: owner.token })).status).toBe(204);
    expect((await call("GET", `/documents/${doc.id}`, { token: owner.token })).status).toBe(404);
  });
});
