import { createOfflineOperation, createUuid } from "@restaurant-pos/business-logic";
import type { OfflineOperation, OrderType, TaxRule } from "@restaurant-pos/types";
import { createOrderSchema, type CreateOrderInput } from "@restaurant-pos/validation";
import { tryCartTotals, type PosCartLine, type PosCharges, EMPTY_CHARGES } from "./cart";

/** Display data carried alongside the validated payload for backend mapping. */
export interface PosOrderPayload extends CreateOrderInput {
  clientLines: PosCartLine[];
}

export interface BackendOrderItem {
  menuItemId: string;
  variantName?: string;
  quantity: number;
  addons: Array<{ name: string; price: number; quantity: number }>;
  discount: number;
  notes?: string;
}

/** Shape accepted by the current `/orders` backend endpoint (rupees, not paise). */
export interface BackendOrderBody {
  branchId: string;
  tableId?: string;
  customerId?: string;
  type: OrderType;
  notes?: string;
  discount: number;
  serviceCharge: number;
  deliveryCharge: number;
  items: BackendOrderItem[];
}

function sameSelection(line: PosCartLine, item: CreateOrderInput["items"][number]): boolean {
  return (
    line.menuItemId === item.menuItemId &&
    (line.variantId ?? undefined) === (item.variantId ?? undefined) &&
    [...line.addonIds].sort().join(",") === [...item.addonIds].sort().join(",")
  );
}

/** Map a validated shared order input to the backend's order body. */
export function toBackendOrderBody(input: PosOrderPayload): BackendOrderBody {
  return {
    branchId: input.branchId,
    tableId: input.tableId,
    customerId: input.customerId,
    type: input.type,
    notes: input.notes,
    discount: (input.orderDiscountMinor ?? 0) / 100,
    serviceCharge: (input.serviceChargeMinor ?? 0) / 100,
    deliveryCharge: (input.deliveryChargeMinor ?? 0) / 100,
    items: input.items.map((item) => {
      const line = input.clientLines.find((entry) => sameSelection(entry, item));
      // The backend multiplies add-on price by quantity, while shared totals
      // add the selected add-ons once per line. Divide so both totals agree.
      const addonPrice = item.addonTotalMinor / 100 / item.quantity;
      return {
        menuItemId: item.menuItemId,
        variantName: line?.variantName ?? undefined,
        quantity: item.quantity,
        addons:
          addonPrice > 0
            ? [{ name: line?.addonNames.join(", ") || "Add-ons", price: addonPrice, quantity: 1 }]
            : [],
        discount: (item.discountMinor ?? 0) / 100,
        notes: item.notes,
      };
    }),
  };
}

export interface BuildOrderDraftInput {
  branchId: string;
  orderType: OrderType;
  lines: PosCartLine[];
  tableId?: string;
  customerId?: string;
  notes?: string;
  charges?: PosCharges;
  serviceTaxRule?: TaxRule;
  idempotencyKey?: string;
}

export type BuildOrderDraftResult =
  | {
      ok: true;
      input: CreateOrderInput;
      payload: PosOrderPayload;
      body: BackendOrderBody;
      idempotencyKey: string;
      totalMinor: number;
    }
  | { ok: false; message: string };

/**
 * Turn the current cart into a validated shared order input plus the legacy
 * backend body. Validation failures return a translation key for the UI.
 */
export function buildOrderDraft(input: BuildOrderDraftInput): BuildOrderDraftResult {
  const idempotencyKey = input.idempotencyKey ?? createUuid();
  const charges = input.charges ?? EMPTY_CHARGES;
  const totals = tryCartTotals(input.lines, charges, input.serviceTaxRule);

  const candidate: CreateOrderInput = {
    branchId: input.branchId,
    tableId: input.orderType === "DINE_IN" ? input.tableId : undefined,
    customerId: input.customerId,
    type: input.orderType,
    items: input.lines.map((line) => ({
      menuItemId: line.menuItemId,
      variantId: line.variantId,
      addonIds: line.addonIds,
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      addonTotalMinor: line.addonTotalMinor,
      discountMinor: line.discountMinor,
      notes: line.notes,
      taxRule: line.taxRule,
    })),
    orderDiscountMinor: charges.orderDiscountMinor,
    serviceChargeMinor: charges.serviceChargeMinor,
    deliveryChargeMinor: charges.deliveryChargeMinor,
    notes: input.notes?.trim() || undefined,
    idempotencyKey,
  };

  const parsed = createOrderSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "validation.order.itemsRequired" };
  }

  const payload: PosOrderPayload = { ...parsed.data, clientLines: input.lines };
  return {
    ok: true,
    input: parsed.data,
    payload,
    body: toBackendOrderBody(payload),
    idempotencyKey,
    totalMinor: totals?.totalMinor ?? 0,
  };
}

/** Queue the exact same payload for later sync when the network is unavailable. */
export function createOrderOfflineOperation(
  payload: PosOrderPayload,
  idempotencyKey: string,
): OfflineOperation<PosOrderPayload> {
  return createOfflineOperation({
    type: "CREATE_ORDER",
    payload,
    idempotencyKey,
  });
}
