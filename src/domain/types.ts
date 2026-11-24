// Allowed values of enum-like fields (SQLite has no enums, so they are strings in the DB).

export const ROLES = ["client", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ["active", "blocked"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ORDER_SIDES = ["buy", "sell"] as const;
export type OrderSide = (typeof ORDER_SIDES)[number];

export const ORDER_TYPES = ["market", "limit"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

// new -> filled | cancelled ; rejected is final from the start
export const ORDER_STATUSES = ["new", "filled", "cancelled", "rejected"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const REJECT_REASONS = ["INSUFFICIENT_FUNDS"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export const TRANSACTION_TYPES = ["deposit", "buy", "sell", "commission"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const SECTORS = ["technology", "energy", "healthcare", "finance", "consumer", "industrials"] as const;
export type Sector = (typeof SECTORS)[number];

export const JOB_STATUSES = ["pending", "done", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
