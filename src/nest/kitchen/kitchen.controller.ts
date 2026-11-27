import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, Patch, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { socket } from "../../lib/socket.js";
import { Permissions } from "../common/decorators/permissions.decorator";
import { RestaurantNetworkOnly } from "../common/decorators/restaurant-network.decorator";
import { PERMISSIONS } from "../common/permissions";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { assertBranchAccess, scopedBranchId } from "../common/branch-scope";
import {
  DEFAULT_KITCHEN_STATION,
  isKitchenTicketStatus,
  itemStatusForTicketStatus,
} from "../../lib/order-item-status.js";

@ApiTags("kitchen")
@ApiBearerAuth()
@Controller("kitchen")
export class KitchenController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  @Get("tickets")
  @Permissions(PERMISSIONS.kitchen.view)
  async tickets(
    @Query("branchId") branchId: string | undefined,
    @Query("station") station: string | undefined,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const allowedBranchId = scopedBranchId(user, branchId);
    const tickets = await this.prisma.kitchenTicket.findMany({
      where: station ? { station } : {},
      include: {
        order: {
          include: { items: { include: { menuItem: true, addons: true } }, table: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    return allowedBranchId ? tickets.filter((ticket) => ticket.order?.branchId === allowedBranchId) : tickets;
  }

  @Patch("tickets/:id")
  @Permissions(PERMISSIONS.kitchen.update)
  @RestaurantNetworkOnly()
  async update(
    @Param("id") id: string,
    @Body() body: { status: string },
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request
  ) {
    if (!isKitchenTicketStatus(body.status)) throw new BadRequestException("Invalid kitchen ticket status");

    const existing = await this.prisma.kitchenTicket.findUnique({
      where: { id },
      include: { order: { include: { items: { include: { menuItem: true } } } } },
    });
    if (!existing) throw new NotFoundException(`Kitchen ticket ${id} not found`);
    assertBranchAccess(user, existing.order?.branchId);

    const status = body.status;
    const itemStatus = itemStatusForTicketStatus(status);
    // Tickets are grouped by station. Fall back to all items for tickets
    // created before stations were assigned so no item misses a transition.
    const stationItems = existing.order.items.filter(
      (item) => (item.menuItem?.station || DEFAULT_KITCHEN_STATION) === existing.station
    );
    const affectedItems = stationItems.length ? stationItems : existing.order.items;
    const affectedItemIds = affectedItems.map((item) => item.id);

    const data: Record<string, unknown> = { status };
    if (status === "PREPARING" || status === "ACCEPTED") data.startedAt = new Date();
    if (status === "READY" || status === "COMPLETED") data.readyAt = new Date();

    const ticket = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.kitchenTicket.update({ where: { id }, data });
      await tx.orderItem.updateMany({
        where: { id: { in: affectedItemIds } },
        data: { status: itemStatus },
      });

      const tickets = await tx.kitchenTicket.findMany({ where: { orderId: updated.orderId } });
      if (tickets.length > 0 && tickets.every((candidate) => candidate.status === "READY" || candidate.status === "COMPLETED")) {
        await tx.order.update({ where: { id: updated.orderId }, data: { status: "READY" } });
      } else if (status === "PREPARING" || status === "ACCEPTED") {
        await tx.order.update({ where: { id: updated.orderId }, data: { status: "PREPARING" } }).catch(() => undefined);
      }
      return updated;
    });

    await this.audit.record(
      "STATUS",
      "KitchenTicket",
      ticket.id,
      { status, itemStatus, itemIds: affectedItemIds },
      { userId: user?.id, ip: request.ip, userAgent: request.headers["user-agent"] }
    );

    const order = await this.prisma.order.findUnique({ where: { id: ticket.orderId } });
    if (order?.branchId) {
      socket.io?.to(`branch:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
      socket.io?.to(`kitchen:${order.branchId}`).emit("ticket:updated", { ...ticket, itemStatus, itemIds: affectedItemIds });
      socket.io?.to(`kitchen:${order.branchId}`).emit("order:updated", { id: order.id, status: order.status });
    }
    return ticket;
  }
}
