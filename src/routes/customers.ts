import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  const search = req.query.search as string;
  const where: any = {};
  if (search) where.OR = [{ name: { contains: search } }, { phone: { contains: search } }];
  res.json(await prisma.customer.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }));
});
router.get("/:id", async (req, res) => res.json(await prisma.customer.findUnique({ where: { id: req.params.id }, include: { orders: true, feedback: true } })));
router.post("/", async (req, res) => res.status(201).json(await prisma.customer.create({ data: req.body })));
router.put("/:id", async (req, res) => res.json(await prisma.customer.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/:id", async (req, res) => { await prisma.customer.delete({ where: { id: req.params.id } }); res.status(204).end(); });

router.post("/:id/loyalty", async (req, res) => {
  const { points, type, orderId } = req.body;
  await prisma.loyaltyTransaction.create({ data: { customerId: req.params.id, points, type, orderId } });
  const delta = type === "EARN" ? points : -points;
  const c = await prisma.customer.update({ where: { id: req.params.id }, data: { loyaltyPoints: { increment: delta } } });
  res.json(c);
});

router.post("/feedback", async (req, res) => res.status(201).json(await prisma.feedback.create({ data: req.body })));

export default router;