import type { AppearanceMode, Locale } from "@restaurant-pos/configuration";

export type ID = string;
export type ISODateString = string;

/** Integer minor currency units (paise for INR). Never use floating point for money. */
export type MoneyMinor = number;

export const ORDER_TYPES = ["DINE_IN", "TAKEAWAY", "PICKUP", "DELIVERY", "COUNTER", "ONLINE"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "SERVED",
  "COMPLETED",
  "CANCELLED"
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const KITCHEN_STATUSES = ["NEW", "ACCEPTED", "PREPARING", "READY", "COMPLETED"] as const;
export type KitchenStatus = (typeof KITCHEN_STATUSES)[number];

export const TABLE_STATUSES = ["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export const KITCHEN_STATIONS = ["MAIN", "GRILL", "BAKERY", "BEVERAGES", "DESSERTS"] as const;
export type KitchenStation = (typeof KITCHEN_STATIONS)[number];

export const PAYMENT_METHODS = ["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TAX_MODES = ["EXCLUSIVE", "INCLUSIVE"] as const;
export type TaxMode = (typeof TAX_MODES)[number];

export const SYNC_STATUSES = ["PENDING", "SYNCING", "SYNCED", "CONFLICT", "FAILED"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const CONFLICT_RESOLUTIONS = ["SERVER_WINS", "LOCAL_WINS", "MANUAL"] as const;
export type ConflictResolution = (typeof CONFLICT_RESOLUTIONS)[number];

export interface LocalizedText {
  en: string;
  ta?: string;
}

export interface User {
  id: ID;
  email: string;
  name: string;
  phone?: string | null;
  roleId: ID;
  role?: Role;
  branchId?: ID | null;
  active: boolean;
  avatarUrl?: string | null;
  permissions: string[];
}

export interface Role {
  id: ID;
  name: string;
  description?: string | null;
  permissions: string[];
}

export interface Branch {
  id: ID;
  restaurantId: ID;
  name: string;
  code: string;
  address?: string | null;
  phone?: string | null;
}

export interface MenuCategory {
  id: ID;
  name: string;
  nameTa?: string | null;
  parentId?: ID | null;
  sortOrder: number;
  imageUrl?: string | null;
  active: boolean;
}

export interface MenuVariant {
  id: ID;
  menuItemId: ID;
  name: string;
  nameTa?: string | null;
  priceDeltaMinor: MoneyMinor;
  available: boolean;
  sku?: string | null;
}

export interface Addon {
  id: ID;
  groupId: ID;
  name: string;
  nameTa?: string | null;
  priceMinor: MoneyMinor;
  available: boolean;
}

export interface AddonGroup {
  id: ID;
  name: string;
  nameTa?: string | null;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  addons: Addon[];
}

export interface MenuItem {
  id: ID;
  categoryId: ID;
  name: string;
  nameTa?: string | null;
  description?: string | null;
  descriptionTa?: string | null;
  imageUrl?: string | null;
  priceMinor: MoneyMinor;
  costMinor: MoneyMinor;
  isVeg: boolean;
  isBestseller: boolean;
  available: boolean;
  taxRate: number;
  prepTime: number;
  station: KitchenStation;
  variants: MenuVariant[];
  addonGroups: AddonGroup[];
}

export interface DiningTable {
  id: ID;
  floorId: ID;
  number: string;
  capacity: number;
  status: TableStatus;
  posX: number;
  posY: number;
  shape: string;
}

export interface Floor {
  id: ID;
  branchId: ID;
  name: string;
  sortOrder: number;
  tables: DiningTable[];
}

export interface TaxRule {
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  mode: TaxMode;
  interState: boolean;
}

export interface TaxBreakdownMinor {
  taxableMinor: MoneyMinor;
  cgstMinor: MoneyMinor;
  sgstMinor: MoneyMinor;
  igstMinor: MoneyMinor;
  totalTaxMinor: MoneyMinor;
}

export interface OrderItemInput {
  menuItemId: ID;
  variantId?: ID;
  addonIds: ID[];
  quantity: number;
  unitPriceMinor: MoneyMinor;
  addonTotalMinor: MoneyMinor;
  discountMinor?: MoneyMinor;
  notes?: string;
  taxRule: TaxRule;
}

export interface OrderItem extends OrderItemInput {
  id: ID;
  variantName?: string | null;
  lineSubtotalMinor: MoneyMinor;
  lineTotalMinor: MoneyMinor;
  tax: TaxBreakdownMinor;
  status: "PENDING" | "PREPARING" | "READY" | "SERVED";
}

export interface OrderTotalsInput {
  lines: OrderItemInput[];
  orderDiscountMinor?: MoneyMinor;
  serviceChargeMinor?: MoneyMinor;
  serviceChargeTaxable?: boolean;
  deliveryChargeMinor?: MoneyMinor;
  serviceTaxRule?: TaxRule;
}

export interface OrderTotals {
  lines: Array<{ input: OrderItemInput; line: TaxBreakdownMinor & { lineSubtotalMinor: MoneyMinor; lineTotalMinor: MoneyMinor } }>;
  subtotalMinor: MoneyMinor;
  discountMinor: MoneyMinor;
  taxableMinor: MoneyMinor;
  cgstMinor: MoneyMinor;
  sgstMinor: MoneyMinor;
  igstMinor: MoneyMinor;
  taxMinor: MoneyMinor;
  serviceChargeMinor: MoneyMinor;
  deliveryChargeMinor: MoneyMinor;
  totalMinor: MoneyMinor;
}

export interface Order {
  id: ID;
  orderNumber: string;
  branchId: ID;
  tableId?: ID | null;
  customerId?: ID | null;
  type: OrderType;
  status: OrderStatus;
  subtotalMinor: MoneyMinor;
  discountMinor: MoneyMinor;
  taxMinor: MoneyMinor;
  serviceChargeMinor: MoneyMinor;
  deliveryChargeMinor: MoneyMinor;
  totalMinor: MoneyMinor;
  notes?: string | null;
  items: OrderItem[];
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface Payment {
  id: ID;
  orderId: ID;
  method: PaymentMethod;
  amountMinor: MoneyMinor;
  reference?: string | null;
  status: "SUCCESS" | "PENDING" | "FAILED" | "REFUNDED";
  idempotencyKey: string;
  createdAt: ISODateString;
}

export interface Invoice {
  id: ID;
  orderId: ID;
  invoiceNumber: string;
  cgstMinor: MoneyMinor;
  sgstMinor: MoneyMinor;
  igstMinor: MoneyMinor;
  subtotalMinor: MoneyMinor;
  totalMinor: MoneyMinor;
  pdfUrl?: string | null;
  createdAt: ISODateString;
}

export interface RecipeItem {
  ingredientId: ID;
  quantity: number;
  unit: string;
}

export interface Recipe {
  id: ID;
  menuItemId: ID;
  name?: string | null;
  items: RecipeItem[];
}

export interface OfflineOperation<T = unknown> {
  id: string;
  idempotencyKey: string;
  type: "CREATE_ORDER" | "UPDATE_KITCHEN_STATUS" | "RECORD_PAYMENT" | "UPDATE_TABLE" | "STOCK_ADJUSTMENT";
  payload: T;
  createdAt: ISODateString;
  attempts: number;
  status: SyncStatus;
  lastError?: string;
}

export interface UserPreferences {
  appearance: AppearanceMode;
  locale: Locale;
  branchId?: ID;
}
