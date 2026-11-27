export const STORAGE_KEYS = {
  auth: "pos.auth.v1",
  preferences: "pos.preferences.v1",
  cart: "pos.cart.v1",
  offlineQueue: "pos.offline-queue.v1",
  hardware: "pos.hardware.v1",
  desktopCache: "pos.desktop-cache.v1"
} as const;

export const SYNC_CONFIG = {
  maxAttempts: 5,
  baseDelayMs: 1000,
  maxDelayMs: 60000,
  batchSize: 25
} as const;

export const RECEIPT_WIDTHS = {
  mm58: 32,
  mm80: 48,
  a4: 80
} as const;

export const KITCHEN_STATION_LABEL_KEYS = {
  MAIN: "kitchen.stations.main",
  GRILL: "kitchen.stations.grill",
  BAKERY: "kitchen.stations.bakery",
  BEVERAGES: "kitchen.stations.beverages",
  DESSERTS: "kitchen.stations.desserts"
} as const;

export const ORDER_TYPE_LABEL_KEYS = {
  DINE_IN: "pos.orderTypes.dineIn",
  TAKEAWAY: "pos.orderTypes.takeaway",
  PICKUP: "pos.orderTypes.pickup",
  DELIVERY: "pos.orderTypes.delivery",
  COUNTER: "pos.orderTypes.counter",
  ONLINE: "pos.orderTypes.online"
} as const;

export const PAYMENT_METHODS = ["CASH", "UPI", "QR", "CARD", "ONLINE", "BANK_TRANSFER"] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL_KEYS = {
  CASH: "billing.methods.cash",
  UPI: "billing.methods.upi",
  QR: "billing.methods.qr",
  CARD: "billing.methods.card",
  ONLINE: "billing.methods.online",
  BANK_TRANSFER: "billing.methods.bankTransfer"
} satisfies Record<PaymentMethod, string>;
