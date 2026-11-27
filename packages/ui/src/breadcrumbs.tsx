import * as React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "./cn";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps extends React.HTMLAttributes<HTMLElement> {
  items: BreadcrumbItem[];
  separator?: React.ReactNode;
  label?: string;
}

export function Breadcrumbs({
  items,
  separator,
  label = "Breadcrumb",
  className,
  ...props
}: BreadcrumbsProps) {
  return (
    <nav aria-label={label} className={cn("ui-breadcrumbs flex min-w-0 items-center gap-1.5", className)} {...props}>
      <ol className="flex min-w-0 items-center gap-1.5">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <React.Fragment key={`${item.label}-${index}`}>
              <li className="flex min-w-0 items-center gap-1.5">
                {item.href && !last ? (
                  <a
                    href={item.href}
                    className="ui-breadcrumbs__link truncate rounded-[var(--radius-sm)] text-xs font-medium text-muted outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/20"
                  >
                    {item.label}
                  </a>
                ) : (
                  <span
                    aria-current={last ? "page" : undefined}
                    className={cn(
                      "truncate text-xs font-medium",
                      last ? "text-foreground" : "text-muted"
                    )}
                  >
                    {item.label}
                  </span>
                )}
              </li>
              {!last ? (
                <li aria-hidden className="flex shrink-0 text-subtle">
                  {separator ?? <ChevronRight size={14} />}
                </li>
              ) : null}
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
