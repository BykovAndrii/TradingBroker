// Building blocks shared by all modules.
// .meta({ id }) gives a schema a name in OpenAPI (components/schemas/<id>).

import { z } from "zod";
import { ApiError } from "./errors.js";

export const ErrorDetailSchema = z.strictObject({
  field: z.string().optional().meta({ description: "Where the problem is: body field, query.<name>, header.<name>" }),
  issue: z.string().meta({ example: "too_small" }),
  message: z.string(),
});

export const ErrorSchema = z
  .strictObject({
    code: z.string().meta({ example: "VALIDATION_ERROR", description: "Stable machine-readable code" }),
    message: z.string().meta({ example: "Invalid request body" }),
    details: z.array(ErrorDetailSchema),
  })
  .meta({ id: "Error", description: "Every error response of the API has this shape" });

export const Money = z.number().meta({ description: "Amount in conventional units, 2 decimals", example: 1524.5 });
export const DateTime = z.iso.datetime().meta({ example: "2026-11-24T10:15:00.000Z" });

// Paginated list: { items, page, size, totalItems, totalPages }
export function pageOf<T extends z.ZodType>(item: T, id: string) {
  return z
    .strictObject({
      items: z.array(item),
      page: z.number().int().meta({ example: 1 }),
      size: z.number().int().meta({ example: 20 }),
      totalItems: z.number().int().meta({ example: 42 }),
      totalPages: z.number().int().meta({ example: 3 }),
    })
    .meta({ id });
}

// Query parameters arrive as strings: z.coerce turns "2" into 2 ("abc" fails -> 400)
export const PaginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1).meta({ description: "Page number, starts at 1" }),
  size: z.coerce.number().int().min(1).max(100).default(20).meta({ description: "Items per page, 1..100" }),
});

export type Pagination = z.output<typeof PaginationQuery>;

export function paginate<T>(items: T[], totalItems: number, { page, size }: Pagination) {
  return { items, page, size, totalItems, totalPages: Math.ceil(totalItems / size) };
}

export const skipTake = ({ page, size }: Pagination) => ({ skip: (page - 1) * size, take: size });

// Period filter: ?from=2026-11-01&to=2026-11-24 (dates are UTC days, "to" is inclusive)
// or full ISO timestamps: ?from=2026-11-01T10:00:00Z
const dateOrDateTime = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const PeriodQuery = z
  .object({
    from: dateOrDateTime.optional().meta({ description: "Start of period: YYYY-MM-DD or ISO date-time (inclusive)" }),
    to: dateOrDateTime.optional().meta({ description: "End of period: YYYY-MM-DD (whole day included) or ISO date-time (inclusive)" }),
  });

export function periodToRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  const range: { gte?: Date; lte?: Date } = {};
  if (from) range.gte = new Date(from.length === 10 ? `${from}T00:00:00.000Z` : from);
  if (to) range.lte = new Date(to.length === 10 ? `${to}T23:59:59.999Z` : to);
  if (range.gte && range.lte && range.gte > range.lte) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid request query", [
      { field: "query.from", issue: "invalid_range", message: "from must not be later than to" },
    ]);
  }
  return range;
}
