import type { Prisma } from "@prisma/client";
import { D, round2, str } from "./money";

/**
 * Create the order's GST invoice once (and only once) after it is fully paid.
 * Shared by direct payments and split settlement so both ledger paths produce
 * the same invoice numbers and tax breakdown.
 */
export async function ensureInvoiceForOrder(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { invoice: true } });
  if (!order || order.invoice) return;

  const taxConfig = await tx.taxConfig.findFirst({ where: { active: true } });
  const taxable = D(order.subtotal);
  const cgst = round2(taxable.times(taxConfig?.cgst ?? 0).dividedBy(100));
  const sgst = round2(taxable.times(taxConfig?.sgst ?? 0).dividedBy(100));
  const igst = round2(taxable.times(taxConfig?.igst ?? 0).dividedBy(100));

  await tx.invoice.create({
    data: {
      orderId: order.id,
      invoiceNumber: `INV-${Date.now()}-${order.id.slice(-4)}`,
      cgst: str(cgst),
      sgst: str(sgst),
      igst: str(igst),
      subtotal: str(D(order.subtotal)),
      total: str(D(order.total)),
    },
  });
}
