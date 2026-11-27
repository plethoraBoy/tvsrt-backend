import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  const branchId = req.query.branchId as string;
  res.json(await prisma.floor.findMany({ where: branchId ? { branchId } : undefined, include: { tables: true }, orderBy: { sortOrder: "asc" } }));
});
router.post("/", async (req, res) => res.status(201).json(await prisma.floor.create({ data: req.body })));
router.put("/:id", async (req, res) => res.json(await prisma.floor.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/:id", async (req, res) => { await prisma.floor.delete({ where: { id: req.params.id } }); res.status(204).end(); });

router.get("/:floorId/tables", async (req, res) => res.json(await prisma.diningTable.findMany({ where: { floorId: req.params.floorId } })));
router.post("/tables", async (req, res) => res.status(201).json(await prisma.diningTable.create({ data: req.body })));
router.put("/tables/:id", async (req, res) => res.json(await prisma.diningTable.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/tables/:id", async (req, res) => { await prisma.diningTable.delete({ where: { id: req.params.id } }); res.status(204).end(); });

export default router;