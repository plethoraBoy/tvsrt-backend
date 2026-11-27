import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request } from "express";
import { catchError, from, map, mergeMap, Observable, throwError } from "rxjs";
import { ReadCacheService } from "../common/cache.service";

/** Menu-module route prefixes whose writes make cached list results stale. */
const MENU_PATH = /^\/(?:api\/)?(?:categories|menu-items|menu-csv)(?:\/|$)/;

/**
 * Any write in the menu module makes cached list results stale. Registered as
 * an APP_INTERCEPTOR in MenuModule so Nest injects ReadCacheService into it;
 * the path check keeps it inert for every other module's routes.
 */
@Injectable()
export class MenuCacheInvalidationInterceptor implements NestInterceptor {
  // Explicit @Inject also works under esbuild/vitest, which does not emit
  // design:paramtypes metadata for constructor parameters.
  constructor(@Inject(ReadCacheService) private readonly cache: ReadCacheService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const request = context.switchToHttp().getRequest<Request>();
    if (["GET", "HEAD", "OPTIONS"].includes(request.method) || !MENU_PATH.test(request.path ?? "")) {
      return next.handle();
    }

    const invalidate = () =>
      Promise.all([this.cache.invalidate("menu-items"), this.cache.invalidate("categories")]);

    return next.handle().pipe(
      mergeMap((value) => from(invalidate()).pipe(map(() => value))),
      catchError((error: unknown) =>
        from(invalidate().catch(() => undefined)).pipe(mergeMap(() => throwError(() => error)))
      )
    );
  }
}
