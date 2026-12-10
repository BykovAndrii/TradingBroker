// Shapes of API responses used by the UI. The source of truth is the OpenAPI
// document (/api/v1/openapi.json); these are hand-written copies of what the UI reads.

export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface UserProfile {
  id: number;
  email: string;
  name: string | null;
  role: "client" | "admin";
  status: "active" | "blocked";
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  refreshExpiresIn: number;
  user: UserProfile;
}

export const SECTORS = ["technology", "energy", "healthcare", "finance", "consumer", "industrials"] as const;
export type Sector = (typeof SECTORS)[number];

export interface Instrument {
  ticker: string;
  name: string;
  sector: Sector;
  description: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
}

export interface PriceHistory {
  ticker: string;
  points: { date: string; price: number }[];
}

export type OrderSide = "buy" | "sell";
export type OrderStatus = "new" | "filled" | "cancelled" | "rejected";
export const ORDER_STATUSES: OrderStatus[] = ["new", "filled", "cancelled", "rejected"];

export interface Order {
  id: number;
  ticker: string;
  side: OrderSide;
  type: "market" | "limit";
  quantity: number;
  limitPrice: number | null;
  price: number;
  amount: number;
  commission: number;
  total: number;
  status: OrderStatus;
  rejectReason: "INSUFFICIENT_FUNDS" | null;
  createdAt: string;
  updatedAt: string;
  executedAt: string | null;
  cancelledAt: string | null;
}

export interface Position {
  ticker: string;
  name: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  averagePrice: number;
  currentPrice: number;
  costBasis: number;
  marketValue: number;
  profit: number;
  profitPercent: number;
}

export interface Portfolio {
  cash: { balance: number; reserved: number; available: number };
  positions: Position[];
  totals: { costBasis: number; marketValue: number; profit: number; profitPercent: number; equity: number };
}

export const TRANSACTION_TYPES = ["deposit", "buy", "sell", "commission"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export interface Transaction {
  id: number;
  type: TransactionType;
  amount: number;
  balanceAfter: number;
  description: string;
  orderId: number | null;
  createdAt: string;
}

export interface DocumentInfo {
  id: number;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export const DIGESTS = ["none", "daily", "weekly"] as const;
export const CHANNELS = ["email", "sms", "push"] as const;

export interface Settings {
  emailNotifications: boolean;
  orderUpdates: boolean;
  newsletter: boolean;
  digest: (typeof DIGESTS)[number];
  channels: (typeof CHANNELS)[number][];
}

export interface Rule {
  id: number;
  title: string;
  text: string;
}
