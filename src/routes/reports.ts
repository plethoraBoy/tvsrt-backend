import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/sales", async (req, res) => {
  const branchId = req.query.branchId as string;
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 86400000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  const where: any = { createdAt: { gte: from, lte: to }, status: { not: "CANCELLED" } };
  if (branchId) where.branchId = branchId;
  const orders = await prisma.order.findMany({ where, include: { items: { include: { menuItem: true } } } });
  const totalSales = orders.reduce((s, o) => s + Number(o.total), 0);
  const totalOrders = orders.length;
  const avg = totalOrders ? totalSales / totalOrders : 0;
  // by day
  const byDay: Record<string, number> = {};
  for (const o of orders) {
    const key = o.createdAt.toISOString().slice(0, 10);
    byDay[key] = (byDay[key] || 0) + Number(o.total);
  }
  // top items
  const itemMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const o of orders) {
    for (const it of o.items) {
      const k = it.menuItemId;
      if (!itemMap[k]) itemMap[k] = { name: it.menuItem?.name || k, qty: 0, revenue: 0 };
      itemMap[k].qty += it.quantity;
      itemMap[k].revenue += Number(it.total);
    }
  }
  const topItems = Object.values(itemMap).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  // payment breakdown
  const payments = await prisma.payment.findMany({ where: { createdAt: { gte: from, lte: to } } });
  const payBreak: Record<string, number> = {};
  for (const p of payments) payBreak[p.method] = (payBreak[p.method] || 0) + Number(p.amount);
  res.json({ totalSales, totalOrders, avgOrderValue: avg, byDay, topItems, paymentBreakdown: payBreak });
});

router.get("/inventory", async (req, res) => {
  const branchId = req.query.branchId as string;
  const inv = await prisma.inventory.findMany({ where: branchId ? { branchId } : undefined, include: { ingredient: true, branch: true } });
  res.json(inv);
});

router.get("/staff", async (req, res) => {
  const branchId = req.query.branchId as string;
  const users = await prisma.user.findMany({ where: branchId ? { branchId } : undefined, include: { role: true } });
  res.json(users);
});

router.get("/dashboard", async (req, res) => {
  const branchId = req.query.branchId as string;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const where: any = { createdAt: { gte: today, lt: tomorrow }, status: { not: "CANCELLED" } };
  if (branchId) where.branchId = branchId;
  const orders = await prisma.order.findMany({ where, include: { items: { include: { menuItem: true } } } });
  const totalSales = orders.reduce((s, o) => s + Number(o.total), 0);
  const totalOrders = orders.length;
  const pending = orders.filter((o) => ["PENDING", "ACCEPTED", "PREPARING"].includes(o.status)).length;
  const completed = orders.filter((o) => o.status === "COMPLETED" || o.status === "READY" || o.status === "SERVED").length;
  const cancelled = await prisma.order.count({ where: { ...where, status: "CANCELLED" } });
  // low stock
  const inv = await prisma.inventory.findMany({ where: branchId ? { branchId } : undefined, include: { ingredient: true } });
  const lowStock = inv.filter((i) => Number(i.quantity) <= Number(i.ingredient.minStock || 0));
  // best sellers today
  const itemMap: Record<string, { name: string; qty: number }> = {};
  for (const o of orders) for (const it of o.items) {
    if (!itemMap[it.menuItemId]) itemMap[it.menuItemId] = { name: it.menuItem?.name || it.menuItemId, qty: 0 };
    itemMap[it.menuItemId].qty += it.quantity;
  }
  const bestSellers = Object.values(itemMap).sort((a, b) => b.qty - a.qty).slice(0, 5);
  // recent transactions
  const recent = await prisma.order.findMany({ where: branchId ? { branchId } : undefined, orderBy: { createdAt: "desc" }, take: 8, include: { items: true, customer: true, table: true } });
  res.json({ totalSales, totalOrders, avgOrderValue: totalOrders ? totalSales / totalOrders : 0, pending, completed, cancelled, lowStock, bestSellers, recent });
});

export default router;