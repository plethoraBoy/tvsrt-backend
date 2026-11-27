export interface BatchReference {
  id: string;
  name?: string;
  unit?: string;
  status?: string;
  ingredientId?: string;
}

export interface IngredientBatchRecord {
  id: string;
  batchCode: string;
  branchId: string;
  branch: BatchReference | null;
  ingredientId: string;
  ingredient: BatchReference;
  quantity: string;
  expiryDate: string;
  supplierId: string | null;
  supplier: BatchReference | null;
  purchaseOrderId: string | null;
  purchaseOrder: BatchReference | null;
  purchaseOrderItemId: string | null;
  purchaseOrderItem: BatchReference | null;
  unitCost: string | null;
  receivedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ExpiryStatus = "expired" | "today" | "soon";

export interface ExpiringBatchRecord extends IngredientBatchRecord {
  daysUntilExpiry: number;
  expiryStatus: ExpiryStatus;
}

export interface BatchUsageRecord {
  id: string;
  batchId: string;
  quantity: string;
  usageType: "USAGE" | "WASTAGE" | "SPOILAGE";
  reason: string | null;
  userId: string | null;
  createdAt: string;
}

export interface BatchUsageResult {
  batch: IngredientBatchRecord;
  usage: BatchUsageRecord;
}
