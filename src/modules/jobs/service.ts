// Long-running operations. POST /orders/bulk answers 202 at once and the work
// continues in the background; the client polls GET /jobs/{id} until status is done.

import { randomUUID } from "node:crypto";
import { prisma, tx } from "../../db/client.js";
import { orderView, placeOrder, type Trader } from "../../domain/orders.js";
import type { Job } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { toPlaceInput, type CreateOrderInput } from "../orders/schemas.js";

type ItemResult =
  | { index: number; status: "created"; order: ReturnType<typeof orderView> }
  | { index: number; status: "failed"; error: { code: string; message: string } };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startBulkOrderJob(trader: Trader, orders: CreateOrderInput[], durationMs: number): Promise<Job> {
  const job = await tx((db) =>
    db.job.create({
      data: {
        id: randomUUID(),
        userId: trader.id,
        type: "bulk-orders",
        status: "pending",
        input: JSON.stringify(orders),
        total: orders.length,
      },
    }),
  );
  // Not awaited on purpose: the HTTP response goes out now, the job runs on its own
  void runBulkOrderJob(job.id, trader, orders, durationMs);
  return job;
}

async function runBulkOrderJob(jobId: string, trader: Trader, orders: CreateOrderInput[], durationMs: number) {
  const results: ItemResult[] = [];
  const pause = durationMs / orders.length; // spread the work, so progress is visible while polling
  try {
    for (const [index, input] of orders.entries()) {
      await sleep(pause);
      // The job may have been deleted by POST /api/test/reset in the meantime
      if (!(await prisma.job.findUnique({ where: { id: jobId } }))) return;
      try {
        const order = await tx((db) =>
          placeOrder(db, trader, toPlaceInput(input), { jobId }),
        );
        results.push({ index, status: "created", order: orderView(order) });
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        results.push({ index, status: "failed", error: { code: err.code, message: err.message } });
      }
      await tx((db) => db.job.updateMany({ where: { id: jobId }, data: { processed: index + 1 } }));
    }
    await tx((db) =>
      db.job.updateMany({
        where: { id: jobId },
        data: { status: "done", result: JSON.stringify(results), finishedAt: new Date() },
      }),
    );
  } catch (err) {
    console.error(`Job ${jobId} failed`, err);
    await tx((db) =>
      db.job.updateMany({
        where: { id: jobId },
        data: { status: "failed", result: JSON.stringify(results), finishedAt: new Date() },
      }),
    ).catch(() => undefined);
  }
}

// A job cannot survive a restart (it lives in this process): mark leftovers as failed
export async function failInterruptedJobs() {
  await tx((db) =>
    db.job.updateMany({ where: { status: "pending" }, data: { status: "failed", finishedAt: new Date() } }),
  );
}

export function jobView(job: Job) {
  return {
    id: job.id,
    type: job.type as "bulk-orders",
    status: job.status as "pending" | "done" | "failed",
    progress: { processed: job.processed, total: job.total },
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
    results: job.status === "pending" || job.result === null ? null : (JSON.parse(job.result) as ItemResult[]),
  };
}
