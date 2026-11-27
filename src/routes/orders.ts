import { Router, type Request, type Response } from "express";
import { codeForStatus, resolveRequestLocale, translate, type LocaleRequest } from "../nest/common/i18n.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { socket } from "../lib/socket.js";
import { reverseOrderStock } from "../lib/stock.js";
import { generateOrderNumber, isUniqueConstraintError, ORDER_NUMBER_MAX_RETRIES } from "../lib/order-number.js";
import { DEFAULT_KITCHEN_STATION, isOrderItemStatus } from "../lib/order-item-status.js";
import { calculateOrderTotals, D, str } from "../nest/common/money.js";

const router = Router();
router.use(requireAuth);

function routeError(req: Request, res: Response, status: number, key: string) {
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  return res.status(status).json({ code: codeForStatus(status), error: translate(locale, key) });
}

router.get("/", async (req, res) => {
  const branchId = req.query.branchId as string;
  const status = req.query.status as string;
  const type = req.query.type as string;
  const where: any = {};
  if (branchId) where.branchId = branchId;
  if (status) where.status = status;
  if (type) where.type = type;
  const orders = await prisma.order.findMany({
    where,
    include: { items: { include: { addons: true, menuItem: true } }, table: true, customer: true, payments: true, kitchenTickets: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(orders);
});

router.get("/:id", async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: { items: { include: { addons: true, menuItem: true } }, table: true, customer: true, payments: true, kitchenTickets: true, invoice: true },
  });
  res.json(order);
});

router.post("/", async (req: any, res) => {
  const {
    branchId, tableId, customerId, type, items, discount, serviceCharge, deliveryCharge, notes,
  } = req.body;

  if (!branchId) return res.status(400).json({ error: "branchId is required" });
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "At least one item is required" });
  }
  const charges = [discount ?? 0, serviceCharge ?? 0, deliveryCharge ?? 0];
  for (const item of items) {
    if (!Number.isInteger(Number(item?.quantity)) || Number(item.quantity) <= 0) {
      return res.status(400).json({ error: "Item quantities must be positive integers" });
    }
    charges.push(item.discount ?? 0);
  }
  if (charges.some((value) => D(value).isNegative())) {
    return res.status(400).json({ error: "Discounts and charges cannot be negative" });
  }

  const menuRows = await Promise.all(
    items.map((item: any) =>
      prisma.menuItem.findFirst({
        where: { id: item.menuItemId, deletedAt: null },
        include: {
          variants: true,
          recipes: { include: { items: true } },
          addonGroups: { include: { addonGroup: { include: { addons: true } } } },
        },
      }),
    ),
  );

  const lineInputs: Array<{ unitPrice: any; addonTotal: any; quantity: number; discount: number | string; taxRate: any }> = [];
  const itemCreates: any[] = [];
  const stations = new Set<string>();
  const consumption = new Map<string, any>();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const menuItem = menuRows[index];
    if (!menuItem) return res.status(404).json({ error: `Menu item ${item.menuItemId} not found` });
    if (!menuItem.available) return res.status(400).json({ error: `Menu item ${menuItem.name} is not available` });
    stations.add(menuItem.station || DEFAULT_KITCHEN_STATION);

    let unitPrice = D(menuItem.price);
    if (item.variantName) {
      const variant = menuItem.variants.find((candidate: any) => candidate.name === item.variantName);
      if (!variant || !variant.available) {
        return res.status(400).json({ error: `Variant ${item.variantName} is not available for this menu item` });
      }
      unitPrice = unitPrice.plus(variant.priceDelta);
    } else if (menuItem.hasVariants && menuItem.variants.some((candidate: any) => candidate.available)) {
      return res.status(400).json({ error: `Variant is required for ${menuItem.name}` });
    }

    // Never trust client-supplied prices. Resolve every add-on from the menu
    // configuration so the backend remains the single source of truth.
    const allowed = menuItem.addonGroups.flatMap((group: any) => group.addonGroup.addons);
    const resolvedAddons = (item.addons ?? []).flatMap((requested: any) => {
      const quantity = Math.max(1, Math.floor(Number(requested.quantity) || 1));
      if (requested.addonId) {
        const match = allowed.find((addon: any) => addon.id === requested.addonId && addon.available);
        if (!match) return [{ invalid: `Add-on ${requested.addonId} is not available` }];
        return [{ addonName: match.name, price: D(match.price), quantity }];
      }
      const names = String(requested.name ?? requested.addonName ?? "")
        .split(",")
        .map((name: string) => name.trim())
        .filter(Boolean);
      const matches = allowed.filter((addon: any) => addon.available && names.includes(addon.name));
      if (!names.length || matches.length !== names.length) {
        return [{ invalid: "Add-on is not available for this menu item" }];
      }
      return matches.map((addon: any) => ({ addonName: addon.name, price: D(addon.price), quantity }));
    });
    const invalidAddon = resolvedAddons.find((addon: any) => addon.invalid);
    if (invalidAddon) return res.status(400).json({ error: invalidAddon.invalid });

    const addonTotal = resolvedAddons.reduce((sum: any, addon: any) => sum.plus(addon.price.times(addon.quantity)), D(0));
    lineInputs.push({
      unitPrice,
      addonTotal,
      quantity: Number(item.quantity),
      discount: item.discount ?? 0,
      taxRate: menuItem.taxRate,
    });
    itemCreates.push({
      menuItemId: item.menuItemId,
      variantName: item.variantName ?? null,
      quantity: Number(item.quantity),
      unitPrice: str(unitPrice.plus(addonTotal)),
      discount: "0",
      tax: "0",
      total: "0",
      notes: item.notes ?? null,
      addons: {
        create: resolvedAddons.map((addon: any) => ({
          addonName: addon.addonName,
          price: str(addon.price),
          quantity: addon.quantity,
        })),
      },
    });

    for (const recipe of menuItem.recipes) {
      for (const recipeItem of recipe.items) {
        const quantity = D(recipeItem.quantity).times(Number(item.quantity));
        consumption.set(recipeItem.ingredientId, (consumption.get(recipeItem.ingredientId) ?? D(0)).plus(quantity));
      }
    }
  }

  let totals;
  try {
    totals = calculateOrderTotals(lineInputs, {
      orderDiscount: discount ?? 0,
      serviceCharge: serviceCharge ?? 0,
      deliveryCharge: deliveryCharge ?? 0,
    });
  } catch {
    return res.status(400).json({ error: "Invalid order totals or discount" });
  }
  itemCreates.forEach((line, index) => {
    line.discount = str(totals.lines[index].discount);
    line.tax = str(totals.lines[index].tax.total);
    line.total = str(totals.lines[index].total);
  });

  let order: any;
  for (let attempt = 0; ; attempt += 1) {
    try {
      order = await prisma.$transaction(async (tx) => {
        // Conditional decrement inside the same transaction as the order
        // write: an order is never committed without its stock, and stock
        // can never be driven negative by a sale.
        for (const [ingredientId, quantity] of consumption) {
          const deducted = await tx.inventory.updateMany({
            where: { branchId, ingredientId, quantity: { gte: str(quantity) } },
            data: { quantity: { decrement: str(quantity) } },
          });
          if (deducted.count !== 1) throw new Error("INSUFFICIENT_STOCK");
        }
        const created = await tx.order.create({
          data: {
            orderNumber: generateOrderNumber(),
            branchId,
            tableId: tableId || null,
            customerId: customerId || null,
            type: type || "DINE_IN",
            subtotal: str(totals.subtotal),
            discount: str(totals.discount),
            tax: str(totals.tax),
            serviceCharge: str(totals.serviceCharge),
            deliveryCharge: str(totals.deliveryCharge),
            total: str(totals.total),
            notes,
            createdById: req.user?.id,
            items: { create: itemCreates },
          },
          include: { items: { include: { addons: true, menuItem: true } }, table: true, customer: true },
        });
        await tx.kitchenTicket.createMany({
          data: [...stations].map((station) => ({ orderId: created.id, station })),
        });
        if (tableId && (type === "DINE_IN" || !type)) {
          await tx.diningTable.update({ where: { id: tableId }, data: { status: "OCCUPIED" } });
        }
        return created;
      });
      break;
    } catch (error) {
      if (error instanceof Error && error.message === "INSUFFICIENT_STOCK") {
        return res.status(400).json({ error: "Insufficient stock" });
      }
      if (!isUniqueConstraintError(error) || attempt >= ORDER_NUMBER_MAX_RETRIES) throw error;
    }
  }

  // emit
  socket.io?.to(`branch:${branchId}`).emit("order:new", order);
  socket.io?.to(`kitchen:${branchId}`).emit("order:new", order);

  res.status(201).json(order);
});

router.patch("/:id/status", async (req: any, res) => {
  const { status } = req.body;
  const existing = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: { items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } } },
  });
  if (!existing) return routeError(req, res, 404, "api.errors.orderNotFound");

  const order = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({ where: { id: existing.id }, data: { status } });
    if (status === "CANCELLED" && existing.status !== "CANCELLED") {
      await reverseOrderStock(tx, existing, req.user?.id);
    }
    if ((status === "COMPLETED" || status === "CANCELLED") && existing.tableId) {
      await tx.diningTable.update({ where: { id: existing.tableId }, data: { status: "AVAILABLE" } }).catch(() => {});
    }
    return updated;
  });

  if (existing.branchId) {
    socket.io?.to(`branch:${existing.branchId}`).emit("order:updated", order);
    socket.io?.to(`kitchen:${existing.branchId}`).emit("order:updated", order);
  }
  res.json(order);
});

router.patch("/:id/items/:itemId/status", async (req, res) => {
  const { status } = req.body;
  if (!isOrderItemStatus(status)) return routeError(req, res, 400, "api.errors.invalidOrderItemStatus");
  const item = await prisma.orderItem.findUnique({
    where: { id: req.params.itemId },
    include: { order: true },
  });
  if (!item || item.orderId !== req.params.id) return routeError(req, res, 404, "api.errors.orderItemNotFound");
  const updated = await prisma.orderItem.update({ where: { id: item.id }, data: { status } });
  if (item.order.branchId) {
    const payload = { id: item.orderId, status: item.order.status, itemId: updated.id, itemStatus: updated.status };
    socket.io?.to(`branch:${item.order.branchId}`).emit("order:updated", payload);
    socket.io?.to(`kitchen:${item.order.branchId}`).emit("order:updated", payload);
  }
  res.json(updated);
});

router.post("/:id/cancel", async (req: any, res) => {
  const existing = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: { items: { include: { menuItem: { include: { recipes: { include: { items: true } } } } } } },
  });
  if (!existing) return routeError(req, res, 404, "api.errors.orderNotFound");

  const order = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({ where: { id: existing.id }, data: { status: "CANCELLED" } });
    if (existing.status !== "CANCELLED") await reverseOrderStock(tx, existing, req.user?.id);
    if (existing.tableId) {
      await tx.diningTable.update({ where: { id: existing.tableId }, data: { status: "AVAILABLE" } }).catch(() => {});
    }
    return updated;
  });

  res.json(order);
});

export default router;