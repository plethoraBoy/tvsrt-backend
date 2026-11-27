import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (_req, res) => res.json(await prisma.branch.findMany({ include: { floors: true, restaurant: true } })));
router.get("/:id", async (req, res) => res.json(await prisma.branch.findUnique({ where: { id: req.params.id }, include: { floors: { include: { tables: true } } } })));
router.post("/", async (req, res) => res.status(201).json(await prisma.branch.create({ data: req.body })));
router.put("/:id", async (req, res) => res.json(await prisma.branch.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/:id", async (req, res) => { await prisma.branch.delete({ where: { id: req.params.id } }); res.status(204).end(); });

export default router;