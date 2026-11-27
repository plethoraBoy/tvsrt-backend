import "reflect-metadata";
import { ConfigModule } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaModule } from "../src/nest/prisma/prisma.module.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import { authorizeSocketRoom, registerSocketHandlers, tokenFromHandshake } from "../src/lib/socket.js";
import { signAccess } from "../src/utils/jwt.js";

describe("Socket room authorization", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let branchId: string;
  let branchIds: string[];
  let adminToken: string;
  let cashierToken: string;
  let kitchenToken: string;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    branchId = (await prisma.branch.findFirstOrThrow()).id;
    branchIds = (
      await prisma.branch.findMany({ where: { deletedAt: null }, select: { id: true } })
    ).map((branch) => branch.id);
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@pos.com" } });
    const cashier = await prisma.user.findUniqueOrThrow({ where: { email: "cashier@pos.com" } });
    const kitchen = await prisma.user.findFirstOrThrow({ where: { role: { name: "Kitchen Staff" } } });
    adminToken = signAccess({ sub: admin.id });
    cashierToken = signAccess({ sub: cashier.id });
    kitchenToken = signAccess({ sub: kitchen.id });
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("rejects missing, invalid and out-of-branch joins", async () => {
    expect((await authorizeSocketRoom(undefined, branchId, "branch")).ok).toBe(false);
    expect((await authorizeSocketRoom("not-a-token", branchId, "branch")).ok).toBe(false);
    expect(await authorizeSocketRoom(cashierToken, "other-branch", "branch")).toMatchObject({
      ok: false,
      reason: "FORBIDDEN_BRANCH",
    });
    expect(await authorizeSocketRoom(cashierToken, branchId, "kitchen")).toMatchObject({
      ok: false,
      reason: "FORBIDDEN_PERMISSION",
    });
  });

  it("allows scoped branch joins, kitchen joins and admin overrides", async () => {
    expect(await authorizeSocketRoom(cashierToken, branchId, "branch")).toMatchObject({ ok: true });
    expect(await authorizeSocketRoom(kitchenToken, branchId, "kitchen")).toMatchObject({ ok: true });
    expect(await authorizeSocketRoom(adminToken, "any-branch", "kitchen")).toMatchObject({ ok: true });
  });

  it("gates the join:kitchen handler before joining a room", async () => {
    const handlers = new Map<string, (branchId: string) => Promise<void>>();
    const joined: string[] = [];
    const errors: Array<{ event: string; reason: string }> = [];
    const client = {
      handshake: { auth: {} },
      on: (event: string, handler: (branchId: string) => Promise<void>) => handlers.set(event, handler),
      join: async (room: string) => {
        joined.push(room);
      },
      emit: (event: string, payload: { event: string; reason: string }) => {
        if (event === "room:error") errors.push(payload);
      },
    };
    const io = { on: (_event: string, handler: (client: typeof client) => void) => handler(client) };
    registerSocketHandlers(io as any);

    await handlers.get("join:kitchen")!(branchId);
    expect(joined).toEqual([]);
    expect(errors.at(-1)?.reason).toBe("UNAUTHORIZED");

    client.handshake.auth = { token: kitchenToken };
    registerSocketHandlers(io as any);
    await handlers.get("join:kitchen")!(branchId);
    expect(joined).toEqual([`kitchen:${branchId}`]);
    expect(tokenFromHandshake({ headers: { authorization: `Bearer ${cashierToken}` } })).toBe(cashierToken);
    expect(tokenFromHandshake({ query: { token: cashierToken } })).toBeUndefined();
  });

  it("expands an admin all-branches join to every kitchen room", async () => {
    const handlers = new Map<string, (branchId: string) => Promise<void>>();
    const joined: string[] = [];
    const client = {
      handshake: { auth: { token: adminToken } },
      on: (event: string, handler: (branchId: string) => Promise<void>) => handlers.set(event, handler),
      join: async (room: string) => {
        joined.push(room);
      },
      emit: () => undefined,
    };
    const io = { on: (_event: string, handler: (client: typeof client) => void) => handler(client) };
    registerSocketHandlers(io as any);

    await handlers.get("join:kitchen")!("all");

    expect(joined.sort()).toEqual(branchIds.map((id) => `kitchen:${id}`).sort());
  });
});
