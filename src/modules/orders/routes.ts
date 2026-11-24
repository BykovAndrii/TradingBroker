import { Router } from "express";
import { prisma, tx, type Tx } from "../../db/client.js";
import { cancelOrder, getOwnedOrder, orderView, placeOrder } from "../../domain/orders.js";
import { RouteGroup } from "../../lib/route.js";
import { paginate, periodToRange, skipTake } from "../../lib/schemas.js";
import { parseBody, parseParams, parseQuery } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { config } from "../../config.js";
import { JobSchema } from "../jobs/routes.js";
import { jobView, startBulkOrderJob } from "../jobs/service.js";
import { IdempotencyHeaders, idempotencyKey, withIdempotency } from "./idempotency.js";
import {
  BulkOrdersBody,
  BulkQuery,
  CreateOrderBody,
  ListOrdersQuery,
  OrderIdParams,
  OrderPageSchema,
  OrderSchema,
  toPlaceInput,
  type CreateOrderInput,
} from "./schemas.js";

// Same order, same hash: key order and "limitPrice: null" vs missing do not matter
const normalize = (body: CreateOrderInput) => ({
  ticker: body.ticker.toUpperCase(),
  side: body.side,
  quantity: body.quantity,
  limitPrice: body.limitPrice ?? null,
});

export function orderRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "post",
    path: "/orders",
    tags: ["Orders"],
    summary: "Place a buy or sell order",
    description: [
      "Market order (no limitPrice): filled immediately at the current price.",
      "Limit order: filled immediately if the price is already good enough, otherwise stays `new`.",
      "",
      "Not enough money is **not** an HTTP error: the order is created (201) with status `rejected`",
      "and rejectReason `INSUFFICIENT_FUNDS` (business rule 2). Selling more than you have is a 409.",
    ].join("\n"),
    body: CreateOrderBody,
    headers: IdempotencyHeaders,
    responses: {
      201: {
        description: "Order created (status filled, new or rejected). A replay of an Idempotency-Key returns the same 201.",
        schema: OrderSchema,
        headers: {
          Location: { description: "URL of the new order", schema: { type: "string" } },
          "Idempotent-Replayed": { description: "true when the response was replayed for a repeated Idempotency-Key", schema: { type: "string" } },
        },
      },
    },
    errors: {
      400: ["VALIDATION_ERROR"],
      409: ["TOO_MANY_ACTIVE_ORDERS", "INSUFFICIENT_POSITION"],
      422: ["UNPROCESSABLE", "IDEMPOTENCY_KEY_REUSED"],
    },
    handler: async (req, res) => {
      const body = parseBody(CreateOrderBody, req);
      const key = idempotencyKey(req);
      const user = currentUser(req);

      const create = async (db: Tx) => {
        const order = await placeOrder(db, user, toPlaceInput(body));
        return { status: 201, body: orderView(order) };
      };
      const result = await tx(async (db) =>
        key ? withIdempotency(db, user.id, key, normalize(body), () => create(db)) : { ...(await create(db)), replayed: false },
      );

      const order = result.body as { id: number };
      if (key) res.set("Idempotent-Replayed", String(result.replayed));
      res.status(result.status).location(`${prefix}/orders/${order.id}`).json(result.body);
    },
  });

  routes.add({
    method: "post",
    path: "/orders/bulk",
    tags: ["Orders"],
    summary: "Place up to 20 orders as a background job (202 Accepted)",
    description: [
      "The request is validated at once (400/422 for the whole request). Then the server answers **202**",
      "with `Location: /api/v1/jobs/{id}` and processes the orders in the background (about 3 s, see delayMs).",
      "Poll the job until `status` is `done`; business errors of single orders are in `results[i].error`.",
    ].join(" "),
    body: BulkOrdersBody,
    query: BulkQuery,
    responses: {
      202: {
        description: "Accepted, job is pending",
        schema: JobSchema,
        headers: {
          Location: { description: "URL of the job to poll", schema: { type: "string" } },
          "Retry-After": { description: "Seconds to wait before the first poll", schema: { type: "integer" } },
        },
      },
    },
    errors: { 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(BulkOrdersBody, req);
      const { delayMs } = parseQuery(BulkQuery, req);
      const job = await startBulkOrderJob(currentUser(req), body.orders, delayMs ?? config.bulkJobDelayMs);
      res.status(202).location(`${prefix}/jobs/${job.id}`).set("Retry-After", "1").json(jobView(job));
    },
  });

  routes.add({
    method: "get",
    path: "/orders",
    tags: ["Orders"],
    summary: "List own orders with filters by status, side, ticker and period",
    query: ListOrdersQuery,
    responses: { 200: { description: "Page of orders", schema: OrderPageSchema } },
    handler: async (req, res) => {
      const query = parseQuery(ListOrdersQuery, req);
      const where = {
        userId: currentUser(req).id,
        ...(query.status ? { status: query.status } : {}),
        ...(query.side ? { side: query.side } : {}),
        ...(query.ticker ? { instrument: { ticker: query.ticker.toUpperCase() } } : {}),
        ...(periodToRange(query.from, query.to) ? { createdAt: periodToRange(query.from, query.to) } : {}),
      };
      const direction = query.sort === "createdAt" ? "asc" : "desc";
      const [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          include: { instrument: true },
          orderBy: [{ createdAt: direction }, { id: direction }],
          ...skipTake(query),
        }),
        prisma.order.count({ where }),
      ]);
      res.json(paginate(orders.map(orderView), total, query));
    },
  });

  routes.add({
    method: "get",
    path: "/orders/{id}",
    tags: ["Orders"],
    summary: "Get one own order",
    description: "Someone else's order is a 403 (the API reveals that it exists). Many APIs return 404 instead.",
    params: OrderIdParams,
    responses: { 200: { description: "Order", schema: OrderSchema } },
    errors: { 403: ["NOT_OWNER"], 404: ["ORDER_NOT_FOUND"] },
    handler: async (req, res) => {
      const { id } = parseParams(OrderIdParams, req);
      const order = await getOwnedOrder(prisma, currentUser(req).id, id);
      res.json(orderView(order));
    },
  });

  routes.add({
    method: "post",
    path: "/orders/{id}/cancel",
    tags: ["Orders"],
    summary: "Cancel an order in status new",
    params: OrderIdParams,
    responses: { 200: { description: "Cancelled order", schema: OrderSchema } },
    errors: { 403: ["NOT_OWNER"], 404: ["ORDER_NOT_FOUND"], 409: ["ORDER_NOT_CANCELLABLE"] },
    handler: async (req, res) => {
      const { id } = parseParams(OrderIdParams, req);
      const order = await tx((db) => cancelOrder(db, currentUser(req).id, id));
      res.json(orderView(order));
    },
  });

  return routes.finalize();
}
