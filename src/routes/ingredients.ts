import { Router, type Request, type Response, type NextFunction } from "express";
import { ForbiddenException } from "@nestjs/common";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requirePermission, type AuthRequest } from "../middleware/auth.js";
import { parseBody } from "../nest/common/input-validation.js";
import { ADMIN_ROLES, PERMISSIONS } from "../nest/common/permissions.js";
import {
  ingredientCreateSchema,
  ingredientUpdateSchema,
  supplierCreateSchema,
} from "../nest/common/write-schemas.js";
import { InventoryStockService } from "../nest/inventory/stock.service.js";
import type { PrismaService } from "../nest/prisma/prisma.service.js";

const router = Router();
const stock = new InventoryStockService(prisma as unknown as PrismaService);

router.use(requireAuth);

type Route = (req: AuthRequest, res: Response) => unknown | Promise<unknown>;

/** This legacy router has no global error middleware, so normalize HttpExceptions here. */
function route(handler: Route) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      await handler(req, res);
    } catch (error) {
      const candidate = error as { getStatus?: () => number; getResponse?: () => unknown; status?: number };
      const status =
        typeof candidate.getStatus === "function" ? candidate.getStatus() : (candidate.status ?? 500);
      const response =
        typeof candidate.getResponse === "function" ? candidate.getResponse() : { message: String((error as Error).message ?? error) };
      res.status(status).json(response);
      next();
    }
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function scopedBranch(req: AuthRequest, requested?: string): string {
  const role = req.user?.role?.name ?? "";
  if (ADMIN_ROLES.has(role) || ADMIN_ROLES.has(role.toUpperCase())) {
    if (!requested) throw new ForbiddenException("A branchId is required");
    return requested;
  }
  if (!req.user?.branchId) throw new ForbiddenException("No branch assigned to this account");
  return req.user.branchId;
}

function command(req: AuthRequest, branchId: string): Record<string, unknown> {
  return { ...asRecord(req.body), branchId, actorId: req.user?.id ?? undefined };
}

router.get(
  "/",
  requirePermission(PERMISSIONS.inventory.view),
  route(async (_req, res) => {
    res.json(await prisma.ingredient.findMany({ include: { inventories: true }, orderBy: { name: "asc" } }));
  })
);
router.post(
  "/",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const input = parseBody(ingredientCreateSchema, req.body);
    res.status(201).json(
      await prisma.ingredient.create({
        data: {
          name: input.name,
          nameTa: input.nameTa ?? null,
          unit: input.unit,
          minStock: input.minStock ?? 0,
          costPerUnit: input.costPerUnit ?? 0,
          reorderPoint: input.reorderPoint ?? 0,
          leadTimeDays: input.leadTimeDays ?? 0,
        },
      })
    );
  })
);
router.put(
  "/:id",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const input = parseBody(ingredientUpdateSchema, req.body);
    res.json(await prisma.ingredient.update({ where: { id: req.params.id }, data: input }));
  })
);
router.delete(
  "/:id",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    await prisma.ingredient.delete({ where: { id: req.params.id } });
    res.status(204).end();
  })
);

// Inventory is always branch-scoped; non-admin callers cannot choose another branch.
router.get(
  "/inventory",
  requirePermission(PERMISSIONS.inventory.view),
  route(async (req, res) => {
    const branchId = scopedBranch(req, typeof req.query.branchId === "string" ? req.query.branchId : undefined);
    res.json(
      await prisma.inventory.findMany({
        where: { branchId },
        include: { ingredient: true, branch: true },
      })
    );
  })
);
router.post(
  "/inventory/adjust",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(await stock.adjustStock(command(req, branchId)));
  })
);
router.post(
  "/inventory/set",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(await stock.setStock(command(req, branchId)));
  })
);
router.post(
  "/inventory/deduct",
  requirePermission(PERMISSIONS.orders.create),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(await stock.deductStockForSale(command(req, branchId) as never));
  })
);
router.post(
  "/inventory/returns/customer",
  requirePermission(PERMISSIONS.orders.update),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(await stock.returnCustomerStock(command(req, branchId) as never));
  })
);
router.get(
  "/inventory/movements",
  requirePermission(PERMISSIONS.inventory.view),
  route(async (req, res) => {
    const branchId = scopedBranch(req, typeof req.query.branchId === "string" ? req.query.branchId : undefined);
    res.json(await stock.movementHistory({ ...asRecord(req.query), branchId }));
  })
);

// Suppliers
router.get(
  "/suppliers",
  requirePermission(PERMISSIONS.inventory.view),
  route(async (_req, res) => {
    res.json(await prisma.supplier.findMany());
  })
);
router.post(
  "/suppliers",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const input = parseBody(supplierCreateSchema, req.body);
    res.status(201).json(
      await prisma.supplier.create({
        data: {
          name: input.name,
          contact: input.contact ?? null,
          email: input.email ?? null,
          phone: input.phone ?? null,
          address: input.address ?? null,
          leadTimeDays: input.leadTimeDays ?? 0,
        },
      })
    );
  })
);

// Purchase orders: totals, status and received quantities are server-owned.
router.get(
  "/purchase-orders",
  requirePermission(PERMISSIONS.inventory.view),
  route(async (req, res) => {
    const branchId = scopedBranch(req, typeof req.query.branchId === "string" ? req.query.branchId : undefined);
    res.json(
      await prisma.purchaseOrder.findMany({
        where: { branchId },
        include: { supplier: true, items: { include: { ingredient: true } } },
        orderBy: { createdAt: "desc" },
      })
    );
  })
);
router.post(
  "/purchase-orders",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.status(201).json(await stock.createPurchaseOrder(command(req, branchId), req.user?.id));
  })
);
router.post(
  "/purchase-orders/:id/approve",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(await stock.approvePurchaseOrder(req.params.id, command(req, branchId), req.user?.id));
  })
);
router.post(
  "/purchase-orders/:id/receive",
  requirePermission(PERMISSIONS.inventory.manage),
  route(async (req, res) => {
    const branchId = scopedBranch(req, asRecord(req.body).branchId as string | undefined);
    res.json(
      await stock.receivePurchaseOrder(
        { ...command(req, branchId), purchaseOrderId: req.params.id } as never
      )
    );
  })
);

export default router;
