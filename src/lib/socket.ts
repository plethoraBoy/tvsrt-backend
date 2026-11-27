import { Server, type Socket } from "socket.io";
import type { Server as HttpServer } from "http";
import { verifyAccess } from "../utils/jwt.js";
import { prisma } from "./prisma.js";
import {
  ADMIN_ROLES,
  hasPermission,
  LEGACY_PERMISSION_MAP,
  PERMISSIONS,
  permissionsForRole,
} from "../nest/common/permissions.js";

export const socket = { io: null as Server | null };

export type SocketRoomKind = "branch" | "kitchen";
export type SocketAuthorization = { ok: true; userId: string } | { ok: false; reason: string };

interface SocketHandshake {
  auth?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  query?: Record<string, unknown>;
}

/** Accept the same access token the HTTP guards use, from auth or header only. */
export function tokenFromHandshake(handshake: SocketHandshake): string | undefined {
  // Query-string tokens leak through logs, proxies and browser history; ignore
  // `handshake.query.token` even when an older client still sends it.
  const candidates = [handshake.auth?.token, handshake.headers?.authorization];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const token = candidate.startsWith("Bearer ") ? candidate.slice(7) : candidate;
    if (token) return token;
  }
  return undefined;
}

/** Authorize a room join with JWT authentication, branch scope and RBAC. */
export async function authorizeSocketRoom(
  token: string | undefined,
  branchId: string,
  kind: SocketRoomKind
): Promise<SocketAuthorization> {
  if (typeof branchId !== "string" || !branchId.trim()) return { ok: false, reason: "INVALID_BRANCH" };
  if (!token) return { ok: false, reason: "UNAUTHORIZED" };

  let subject: string | undefined;
  try {
    subject = (verifyAccess(token) as { sub?: string }).sub;
  } catch {
    return { ok: false, reason: "INVALID_TOKEN" };
  }
  if (!subject) return { ok: false, reason: "INVALID_TOKEN" };

  const user = await prisma.user.findFirst({
    where: { id: subject, active: true, deletedAt: null },
    include: { role: true },
  });
  if (!user) return { ok: false, reason: "UNAUTHORIZED" };

  const roleName = user.role?.name ?? "";
  const isAdmin = ADMIN_ROLES.has(roleName) || ADMIN_ROLES.has(roleName.toUpperCase());
  // Admins without a branch assignment operate in "all branches" mode. The
  // special room id lets their clients subscribe to every branch room.
  if (branchId === "all") {
    if (!isAdmin) return { ok: false, reason: "FORBIDDEN_BRANCH" };
    return { ok: true, userId: user.id };
  }
  if (user.branchId && user.branchId !== branchId) return { ok: false, reason: "FORBIDDEN_BRANCH" };
  if (!user.branchId && !isAdmin) return { ok: false, reason: "FORBIDDEN_BRANCH" };

  if (kind === "kitchen" && !isAdmin) {
    const grants = [...permissionsForRole(roleName)];
    const dbPermissions = await prisma.rolePermission.findMany({
      where: { roleId: user.roleId },
      include: { permission: true },
    });
    for (const row of dbPermissions) {
      grants.push(row.permission.key);
      const mapped = LEGACY_PERMISSION_MAP[row.permission.key];
      if (mapped) grants.push(mapped);
    }
    if (!hasPermission(grants, PERMISSIONS.kitchen.view)) return { ok: false, reason: "FORBIDDEN_PERMISSION" };
  }

  return { ok: true, userId: user.id };
}

/** Shared by the Nest and Express servers so both enforce the same rules. */
export function registerSocketHandlers(io: Server): void {
  io.on("connection", (client: Socket) => {
    const token = tokenFromHandshake(client.handshake as SocketHandshake);

    const register = (event: string, kind: SocketRoomKind, ack: string) => {
      client.on(event, async (branchId: string) => {
        try {
          const authorization = await authorizeSocketRoom(token, branchId, kind);
          if (!authorization.ok) {
            client.emit("room:error", { event, reason: authorization.reason });
            return;
          }
          if (branchId === "all") {
            const branches = await prisma.branch.findMany({
              where: { deletedAt: null },
              select: { id: true },
            });
            await Promise.all(branches.map((branch) => client.join(`${kind}:${branch.id}`)));
          } else {
            await client.join(`${kind}:${branchId}`);
          }
          client.emit(ack, { branchId });
        } catch {
          client.emit("room:error", { event, reason: "UNAUTHORIZED" });
        }
      });
    };

    register("join:branch", "branch", "joined:branch");
    register("join:kitchen", "kitchen", "joined:kitchen");
  });
}

export function initSocket(httpServer: HttpServer, corsOrigin: string | string[]) {
  socket.io = new Server(httpServer, { cors: { origin: corsOrigin, credentials: true } });
  registerSocketHandlers(socket.io);
  return socket.io;
}
