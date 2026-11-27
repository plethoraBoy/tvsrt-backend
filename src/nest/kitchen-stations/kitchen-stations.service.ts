import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { parseStationCreate, parseStationUpdate } from "./station-values";

@Injectable()
export class KitchenStationsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(activeOnly = false) {
    return this.prisma.kitchenStation.findMany({
      where: activeOnly ? { active: true } : {},
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
  }

  async create(body: Record<string, unknown>) {
    const input = parseStationCreate(body);
    try {
      return await this.prisma.kitchenStation.create({ data: input });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Station code already exists");
      }
      throw error;
    }
  }

  async update(id: string, body: Record<string, unknown>) {
    const patch = parseStationUpdate(body);
    const existing = await this.prisma.kitchenStation.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException(`Kitchen station ${id} not found`);
    try {
      return await this.prisma.kitchenStation.update({ where: { id }, data: patch });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Station code already exists");
      }
      throw error;
    }
  }
}
