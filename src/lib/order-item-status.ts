/** Shared status vocabularies for order items and kitchen tickets. */
export const ORDER_ITEM_STATUSES = ["PENDING", "PREPARING", "READY", "SERVED"] as const;
export const KITCHEN_TICKET_STATUSES = ["NEW", "ACCEPTED", "PREPARING", "READY", "COMPLETED"] as const;

const TICKET_TO_ITEM_STATUS: Record<(typeof KITCHEN_TICKET_STATUSES)[number], (typeof ORDER_ITEM_STATUSES)[number]> = {
  NEW: "PENDING",
  ACCEPTED: "PREPARING",
  PREPARING: "PREPARING",
  READY: "READY",
  COMPLETED: "SERVED",
};

export function isOrderItemStatus(value: unknown): value is (typeof ORDER_ITEM_STATUSES)[number] {
  return typeof value === "string" && (ORDER_ITEM_STATUSES as readonly string[]).includes(value);
}

export function isKitchenTicketStatus(value: unknown): value is (typeof KITCHEN_TICKET_STATUSES)[number] {
  return typeof value === "string" && (KITCHEN_TICKET_STATUSES as readonly string[]).includes(value);
}

export function itemStatusForTicketStatus(status: (typeof KITCHEN_TICKET_STATUSES)[number]): (typeof ORDER_ITEM_STATUSES)[number] {
  return TICKET_TO_ITEM_STATUS[status];
}

/** Station stored on a ticket/order item when no explicit station is configured. */
export const DEFAULT_KITCHEN_STATION = "MAIN";
