import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  const categoryId = req.query.categoryId as string;
  const search = req.query.search as string;
  const where: any = {};
  if (categoryId) where.categoryId = categoryId;
  if (search) where.name = { contains: search };
  res.json(await prisma.menuItem.findMany({ where, include: { category: true, variants: true, addonGroups: { include: { addonGroup: { include: { addons: true } } } } }, orderBy: { name: "asc" } }));
});
// Static addon routes must precede /:id so "addon-groups" is not treated as an id.
router.get("/addon-groups", async (_req, res) => res.json(await prisma.addonGroup.findMany({ include: { addons: true } })));
router.get("/:id", async (req, res) => res.json(await prisma.menuItem.findUnique({ where: { id: req.params.id }, include: { category: true, variants: true, addonGroups: { include: { addonGroup: { include: { addons: true } } } }, recipes: { include: { items: { include: { ingredient: true } } } } } })));
router.post("/", async (req, res) => res.status(201).json(await prisma.menuItem.create({ data: req.body })));
router.put("/:id", async (req, res) => res.json(await prisma.menuItem.update({ where: { id: req.params.id }, data: req.body })));
router.delete("/:id", async (req, res) => { await prisma.menuItem.delete({ where: { id: req.params.id } }); res.status(204).end(); });

// variants
router.post("/:id/variants", async (req, res) => res.status(201).json(await prisma.menuVariant.create({ data: { ...req.body, menuItemId: req.params.id } })));
router.delete("/variants/:vid", async (req, res) => { await prisma.menuVariant.delete({ where: { id: req.params.vid } }); res.status(204).end(); });

// addon groups
router.post("/addon-groups", async (req, res) => res.status(201).json(await prisma.addonGroup.create({ data: req.body })));
router.post("/addon-groups/:gid/addons", async (req, res) => res.status(201).json(await prisma.addon.create({ data: { ...req.body, groupId: req.params.gid } })));
router.post("/:id/addon-groups/:gid", async (req, res) => res.status(201).json(await prisma.menuItemAddonGroup.create({ data: { menuItemId: req.params.id, addonGroupId: req.params.gid } })));

export default router;