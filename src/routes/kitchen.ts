import { Router, type Request, type Response } from "express";
import { codeForStatus, resolveRequestLocale, translate, type LocaleRequest } from "../nest/common/i18n.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { socket } from "../lib/socket.js";
import {
  DEFAULT_KITCHEN_STATION,
  isKitchenTicketStatus,
  itemStatusForTicketStatus,
} from "../lib/order-item-status.js";

const router = Router();
router.use(requireAuth);

function routeError(req: Request, res: Response, status: number, key: string) {
  const locale = resolveRequestLocale(req as unknown as LocaleRequest);
  return res.status(status).json({ code: codeForStatus(status), error: translate(locale, key) });
}

router.get("/tickets", async (req, res) => {
  const branchId = req.query.branchId as string;
  const station = req.query.station as string;
  const where: any = {};
  if (station) where.station = station;
  const tickets = await prisma.kitchenTicket.findMany({
    where,
    include: { order: { include: { items: { include: { menuItem: true, addons: true } }, table: true } } },
    orderBy: { createdAt: "asc" },
  });
  // filter by branch via order
  const filtered = branchId ? tickets.filter((t) => t.order && (t as any).order.branchId === branchId) : tickets;
  res.json(filtered);
});

router.patch("/tickets/:id", async (req, res) => {
  const { status } = req.body;
  if (!isKitchenTicketStatus(status)) return routeError(req, res, 400, "api.errors.invalidKitchenStatus");

  const existing = await prisma.kitchenTicket.findUnique({
    where: { id: req.params.id },
    include: { order: { include: { items: { include: { menuItem: true } } } } },
  });
  if (!existing) return routeError(req, res, 404, "api.errors.kitchenTicketNotFound");

  const itemStatus = itemStatusForTicketStatus(status);
  const stationItems = existing.order.items.filter(
    (item) => (item.menuItem?.station || DEFAULT_KITCHEN_STATION) === existing.station
  );
  const affectedItems = stationItems.length ? stationItems : existing.order.items;
  const affectedItemIds = affectedItems.map((item) => item.id);

  const data: any = { status };
  if (status === "PREPARING" || status === "ACCEPTED") data.startedAt = new Date();
  if (status === "READY" || status === "COMPLETED") data.readyAt = new Date();

  const ticket = await prisma.$transaction(async (tx) => {
    const updated = await tx.kitchenTicket.update({ where: { id: existing.id }, data });
    await tx.orderItem.updateMany({ where: { id: { in: affectedItemIds } }, data: { status: itemStatus } });

    const tickets = await tx.kitchenTicket.findMany({ where: { orderId: updated.orderId } });
    const allReady = tickets.length > 0 && tickets.every((t) => t.status === "READY" || t.status === "COMPLETED");
    if (allReady) {
      await tx.order.update({ where: { id: updated.orderId }, data: { status: "READY" } });
    } else if (status === "PREPARING" || status === "ACCEPTED") {
      await tx.order.update({ where: { id: updated.orderId }, data: { status: "PREPARING" } }).catch(() => undefined);
    }
    return updated;
  });

  const order = await prisma.order.findUnique({ where: { id: ticket.orderId } });
  if (order?.branchId) {
    socket.io?.to(`branch:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
    socket.io?.to(`kitchen:${order.branchId}`).emit("ticket:updated", { ...ticket, itemStatus, itemIds: affectedItemIds });
    socket.io?.to(`kitchen:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
  }
  res.json(ticket);
});

export default router;
