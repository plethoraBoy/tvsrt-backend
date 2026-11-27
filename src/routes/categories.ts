import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (_req, res) => res.json(await prisma.menuCategory.findMany({ include: { children: true, items: true }, orderBy: { sortOrder: "asc" } })));
router.post("/", async (req, res) => res.status(201).json(await prisma.menuCategory.create({ data: req.body })));
router.put("/:id", async (req, res) => res.json(await prisma.menuCategory.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/:id", async (req, res) => { await prisma.menuCategory.delete({ where: { id: req.params.id } }); res.status(204).end(); });

export default router;