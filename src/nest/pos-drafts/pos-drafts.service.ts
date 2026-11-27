import { BadRequestException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { scopedBranchId } from "../common/branch-scope";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import {
  canReadAllDrafts,
  parseDraftKey,
  parseDraftPayload,
  serializeDraftPayload,
} from "./draft-values";

@Injectable()
export class PosDraftsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private requireUser(user: AuthenticatedUser | undefined): AuthenticatedUser {
    if (!user) throw new UnauthorizedException("Unauthorized");
    return user;
  }

  private visibility(user: AuthenticatedUser): Prisma.PosDraftWhereInput {
    return canReadAllDrafts(user.role?.name) ? {} : { userId: user.id };
  }

  private toRecord(draft: {
    id: string;
    userId: string;
    key: string;
    payload: string;
    branchId: string | null;
    updatedAt: Date;
  }) {
    return { ...draft, payload: parseDraftPayload(draft.payload), updatedAt: draft.updatedAt.toISOString() };
  }

  async list(user: AuthenticatedUser | undefined) {
    const actor = this.requireUser(user);
    const drafts = await this.prisma.posDraft.findMany({
      where: this.visibility(actor),
      orderBy: { updatedAt: "desc" },
    });
    return drafts.map((draft) => this.toRecord(draft));
  }

  async upsert(key: string, body: Record<string, unknown>, user: AuthenticatedUser | undefined) {
    const actor = this.requireUser(user);
    const draftKey = parseDraftKey(key);
    if (!("payload" in body)) throw new BadRequestException("payload is required");

    const branchId = scopedBranchId(actor, typeof body.branchId === "string" ? body.branchId : undefined) ?? null;
    const payload = serializeDraftPayload(body.payload);
    const draft = await this.prisma.posDraft.upsert({
      where: { userId_key: { userId: actor.id, key: draftKey } },
      update: { payload, branchId },
      create: { userId: actor.id, key: draftKey, payload, branchId },
    });
    return this.toRecord(draft);
  }

  async remove(key: string, user: AuthenticatedUser | undefined) {
    const actor = this.requireUser(user);
    const result = await this.prisma.posDraft.deleteMany({
      where: { key: parseDraftKey(key), ...this.visibility(actor) },
    });
    return { deleted: result.count };
  }
}
