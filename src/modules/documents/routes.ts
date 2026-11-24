// File upload (multipart/form-data). Files are small and kept in the database,
// so a reset removes them together with everything else.

import { extname } from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { config } from "../../config.js";
import { prisma, tx } from "../../db/client.js";
import type { Document } from "../../generated/prisma/client.js";
import { ApiError, badRequest, conflict, forbidden, notFound, unprocessable } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { DateTime, pageOf, paginate, PaginationQuery, skipTake } from "../../lib/schemas.js";
import { parseParams, parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";

// Allowed types. A file passes if its extension is known, the declared Content-Type
// (if any) agrees, and the first bytes really look like that format.
const FILE_TYPES = [
  { mime: "application/pdf", extensions: [".pdf"], looksLike: (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/png", extensions: [".png"], looksLike: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", extensions: [".jpg", ".jpeg"], looksLike: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "text/plain", extensions: [".txt"], looksLike: (b: Buffer) => !b.includes(0) && Buffer.from(b.toString("utf8"), "utf8").equals(b) },
];
const GENERIC_MIME = ["application/octet-stream", ""];
const ALLOWED = "PDF, PNG, JPEG or TXT";

export const DocumentSchema = z
  .strictObject({
    id: z.number().int(),
    filename: z.string().meta({ example: "statement.pdf" }),
    mimeType: z.string().meta({ example: "application/pdf" }),
    size: z.number().int().meta({ description: "Bytes", example: 48213 }),
    createdAt: DateTime,
  })
  .meta({ id: "Document" });

export const DocumentPageSchema = pageOf(DocumentSchema, "DocumentPage");

const UploadForm = z.object({
  file: z.string().meta({ format: "binary", description: `${ALLOWED}, up to ${config.maxUploadBytes} bytes` }),
});
const IdParams = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

const view = (d: Omit<Document, "content">) => ({ id: d.id, filename: d.filename, mimeType: d.mimeType, size: d.sizeBytes, createdAt: d.createdAt.toISOString() });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 5 },
  defParamCharset: "utf8", // non-latin file names arrive intact
}).single("file");

// Runs multer and translates its errors into API errors
const receiveFile: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Request must be multipart/form-data with a file field", [
      { field: "header.Content-Type", issue: "unsupported", message: `Got ${req.get("content-type") ?? "none"}` },
    ]);
  }
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(
          new ApiError(413, "FILE_TOO_LARGE", `File is larger than ${config.maxUploadBytes} bytes`, [
            { field: "file", issue: "too_large", message: `Max size: ${config.maxUploadBytes} bytes` },
          ]),
        );
      }
      return next(badRequest("VALIDATION_ERROR", "Invalid multipart form", [{ field: err.field ?? "file", issue: err.code, message: err.message }]));
    }
    next(err);
  });
};

function detectType(file: Express.Multer.File) {
  const extension = extname(file.originalname).toLowerCase();
  const type = FILE_TYPES.find((t) => t.extensions.includes(extension));
  const declared = (file.mimetype ?? "").toLowerCase();
  if (!type || !(GENERIC_MIME.includes(declared) || declared === type.mime) || !type.looksLike(file.buffer)) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", `Only ${ALLOWED} files are accepted`, [
      {
        field: "file",
        issue: "unsupported_type",
        message: `Got "${file.originalname}" declared as ${declared || "nothing"}; extension, declared type and content must agree`,
      },
    ]);
  }
  return type.mime;
}

async function getOwnedDocument(userId: number, id: number) {
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) throw notFound("DOCUMENT_NOT_FOUND", `Document ${id} not found`);
  if (document.userId !== userId) throw forbidden("NOT_OWNER", `Document ${id} belongs to another user`);
  return document;
}

export function documentRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "post",
    path: "/documents",
    tags: ["Documents"],
    summary: "Upload a file (multipart/form-data, field name: file)",
    description: `${ALLOWED}, max ${config.maxUploadBytes} bytes, up to ${config.maxDocumentsPerUser} documents per user.`,
    multipart: UploadForm,
    middleware: [receiveFile],
    responses: {
      201: {
        description: "Uploaded",
        schema: DocumentSchema,
        headers: { Location: { description: "URL of the document", schema: { type: "string" } } },
      },
    },
    errors: {
      400: ["VALIDATION_ERROR"],
      409: ["DOCUMENT_LIMIT_REACHED"],
      413: ["FILE_TOO_LARGE"],
      415: ["UNSUPPORTED_MEDIA_TYPE"],
      422: ["UNPROCESSABLE"],
    },
    handler: async (req, res) => {
      const file = req.file;
      if (!file) throw badRequest("VALIDATION_ERROR", "No file in the form", [{ field: "file", issue: "required", message: "Field is required" }]);
      if (file.size === 0) throw unprocessable("UNPROCESSABLE", "File is empty", [{ field: "file", issue: "empty", message: "File is empty" }]);
      const mimeType = detectType(file);
      const userId = currentUser(req).id;
      const document = await tx(async (db) => {
        const count = await db.document.count({ where: { userId } });
        if (count >= config.maxDocumentsPerUser) {
          throw conflict("DOCUMENT_LIMIT_REACHED", `Limit of ${config.maxDocumentsPerUser} documents reached, delete one first`);
        }
        return db.document.create({
          data: { userId, filename: file.originalname.slice(0, 200), mimeType, sizeBytes: file.size, content: new Uint8Array(file.buffer) },
        });
      });
      res.status(201).location(`${prefix}/documents/${document.id}`).json(view(document));
    },
  });

  routes.add({
    method: "get",
    path: "/documents",
    tags: ["Documents"],
    summary: "List own documents, newest first",
    query: PaginationQuery,
    responses: { 200: { description: "Page of documents", schema: DocumentPageSchema } },
    handler: async (req, res) => {
      const query = parseQuery(PaginationQuery, req);
      const where = { userId: currentUser(req).id };
      const [items, total] = await Promise.all([
        prisma.document.findMany({ where, omit: { content: true }, orderBy: { id: "desc" }, ...skipTake(query) }),
        prisma.document.count({ where }),
      ]);
      res.json(paginate(items.map(view), total, query));
    },
  });

  routes.add({
    method: "get",
    path: "/documents/{id}",
    tags: ["Documents"],
    summary: "Document metadata",
    params: IdParams,
    responses: { 200: { description: "Document", schema: DocumentSchema } },
    errors: { 403: ["NOT_OWNER"], 404: ["DOCUMENT_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      res.json(view(await getOwnedDocument(currentUser(req).id, id)));
    },
  });

  routes.add({
    method: "get",
    path: "/documents/{id}/content",
    tags: ["Documents"],
    summary: "Download the file",
    params: IdParams,
    produces: ["application/pdf", "image/png", "image/jpeg", "text/plain", "application/octet-stream"],
    responses: {
      200: {
        description: "File bytes with the original Content-Type",
        contentType: "application/octet-stream",
        headers: { "Content-Disposition": { description: 'attachment; filename="..."', schema: { type: "string" } } },
      },
    },
    errors: { 403: ["NOT_OWNER"], 404: ["DOCUMENT_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      const document = await getOwnedDocument(currentUser(req).id, id);
      res.type(document.mimeType).attachment(document.filename).send(Buffer.from(document.content));
    },
  });

  routes.add({
    method: "delete",
    path: "/documents/{id}",
    tags: ["Documents"],
    summary: "Delete a document",
    params: IdParams,
    responses: { 204: { description: "Deleted" } },
    errors: { 403: ["NOT_OWNER"], 404: ["DOCUMENT_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(IdParams, req);
      await getOwnedDocument(currentUser(req).id, id);
      await tx((db) => db.document.delete({ where: { id } }));
      res.status(204).end();
    },
  });

  return routes.finalize();
}
