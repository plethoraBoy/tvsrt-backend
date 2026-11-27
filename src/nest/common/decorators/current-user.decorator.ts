import { createParamDecorator, ExecutionContext } from "@nestjs/common";

export interface AuthenticatedUser {
  id: string;
  email: string;
  username?: string | null;
  name: string;
  roleId: string;
  role: { id: string; name: string } | null;
  tenantId?: string | null;
  branchId: string | null;
  branch?: { id: string; name: string } | null;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser | undefined => {
    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    return request.user;
  }
);
