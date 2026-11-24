import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/client.js";
import { JOB_STATUSES } from "../../domain/types.js";
import { forbidden, notFound } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { DateTime } from "../../lib/schemas.js";
import { parseParams } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { OrderSchema } from "../orders/schemas.js";
import { jobView } from "./service.js";

const ItemResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ index: z.number().int(), status: z.literal("created"), order: OrderSchema }),
  z.strictObject({
    index: z.number().int(),
    status: z.literal("failed"),
    error: z.strictObject({ code: z.string().meta({ example: "INSUFFICIENT_POSITION" }), message: z.string() }),
  }),
]);

export const JobSchema = z
  .strictObject({
    id: z.uuid(),
    type: z.literal("bulk-orders"),
    status: z.enum(JOB_STATUSES).meta({ description: "pending -> done (or failed if the job crashed)" }),
    progress: z.strictObject({ processed: z.number().int(), total: z.number().int() }),
    createdAt: DateTime,
    finishedAt: DateTime.nullable(),
    results: z
      .array(ItemResultSchema)
      .nullable()
      .meta({ description: "null while pending; one entry per order in the request, in the same order" }),
  })
  .meta({ id: "Job" });

const JobIdParams = z.object({ id: z.uuid().meta({ example: "3f2c8a8e-1f5e-4c1e-9a64-0d4f7d2b9c11" }) });

export function jobRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/jobs/{id}",
    tags: ["Jobs"],
    summary: "Status of a long-running job (poll until status is not pending)",
    description: "While the job is pending the response has `Retry-After: 1`: a hint how long to wait before the next poll.",
    params: JobIdParams,
    responses: {
      200: {
        description: "Job",
        schema: JobSchema,
        headers: { "Retry-After": { description: "Only while pending: seconds until the next poll", schema: { type: "integer" } } },
      },
    },
    errors: { 403: ["NOT_OWNER"], 404: ["JOB_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(JobIdParams, req);
      const job = await prisma.job.findUnique({ where: { id } });
      if (!job) throw notFound("JOB_NOT_FOUND", `Job ${id} not found`);
      if (job.userId !== currentUser(req).id) throw forbidden("NOT_OWNER", `Job ${id} belongs to another user`);
      if (job.status === "pending") res.set("Retry-After", "1");
      res.json(jobView(job));
    },
  });

  return routes.finalize();
}
