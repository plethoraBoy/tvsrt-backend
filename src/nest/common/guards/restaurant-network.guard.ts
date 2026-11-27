import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { resolveRegisteredDeviceIds, resolveRestaurantLanCidrs } from "../../../config/runtime";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthenticatedUser } from "../decorators/current-user.decorator";
import { RESTAURANT_NETWORK_KEY } from "../decorators/restaurant-network.decorator";
import { isAuthorizedRestaurantIp, normalizeIp } from "../network-policy";

const DENIED_MESSAGE =
  "Restaurant Network Required. Connect to the authorized restaurant Wi-Fi to continue taking orders.";

const FLOOR_ROLES = new Set(["waiter", "captain", "kitchenstaff", "cashier"]);

function roleKey(role: string | null | undefined): string {
  return (role ?? "").toLowerCase().replace(/[\s_-]+/g, "");
}

interface NetworkRequest {
  user?: AuthenticatedUser;
  ip?: string;
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
}

@Injectable()
export class RestaurantNetworkGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<boolean>(RESTAURANT_NETWORK_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const request = context.switchToHttp().getRequest<NetworkRequest>();
    const role = roleKey(request.user?.role?.name);
    // Owners, managers, admins and accountants are the remote Admin mode.
    if (!FLOOR_ROLES.has(role)) return true;

    const deviceHeader = request.headers?.["x-device-id"];
    const deviceId = Array.isArray(deviceHeader) ? deviceHeader[0] : deviceHeader;
    if (!deviceId?.trim()) {
      throw new ForbiddenException(`${DENIED_MESSAGE} A registered device is required.`);
    }
    const id = deviceId.trim();

    const envDevices = resolveRegisteredDeviceIds();
    if (envDevices.length) {
      if (!envDevices.includes(id)) throw new ForbiddenException(`${DENIED_MESSAGE} This device is not registered.`);
    } else {
      // shortcut: a tenant with no registered devices accepts any signed-in device,
      // so existing installations keep working until an admin registers devices.
      const tenantId = request.user?.tenantId;
      if (tenantId) {
        const registered = await this.prisma.registeredDevice.findUnique({
          where: { tenantId_deviceId: { tenantId, deviceId: id } },
        });
        const anyDevice = await this.prisma.registeredDevice.count({ where: { tenantId } });
        if (anyDevice && (!registered || !registered.active)) {
          throw new ForbiddenException(`${DENIED_MESSAGE} This device is not registered.`);
        }
        if (registered?.active) {
          await this.prisma.registeredDevice.update({
            where: { id: registered.id },
            data: { lastSeenAt: new Date() },
          });
        }
      }
    }

    const address = normalizeIp(request.ip ?? request.socket?.remoteAddress);
    if (!isAuthorizedRestaurantIp(address, resolveRestaurantLanCidrs())) {
      throw new ForbiddenException(DENIED_MESSAGE);
    }
    return true;
  }
}
