import * as React from "react";
import { cn } from "./cn";

export const Skeleton = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("skeleton", className)}
    data-slot="skeleton"
    aria-hidden={true}
    aria-busy={true}
    {...props}
  />
));
Skeleton.displayName = "Skeleton";

export interface SkeletonTextProps extends React.HTMLAttributes<HTMLDivElement> {
  lines?: number;
  label?: string;
}

export function SkeletonText({
  lines = 3,
  label,
  className,
  ...props
}: SkeletonTextProps) {
  return (
    <div
      role={label ? "status" : undefined}
      className={cn("flex flex-col gap-2", className)}
      {...props}
    >
      {label ? <span className="sr-only">{label}</span> : null}
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          aria-hidden="true"
          className={cn("h-3", index === lines - 1 && lines > 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

export interface SkeletonCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
}

export function SkeletonCard({ label, className, ...props }: SkeletonCardProps) {
  return (
    <div
      role={label ? "status" : undefined}
      className={cn(
        "space-y-4 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--card)] p-[var(--space-card)]",
        className
      )}
      {...props}
    >
      {label ? <span className="sr-only">{label}</span> : null}
      <div className="flex items-center gap-3">
        <Skeleton aria-hidden="true" className="size-10 shrink-0 rounded-full" />
        <Skeleton aria-hidden="true" className="h-4 w-1/3" />
      </div>
      <SkeletonText lines={3} />
    </div>
  );
}

export interface SkeletonTableProps extends React.HTMLAttributes<HTMLDivElement> {
  rows?: number;
  columns?: number;
  label?: string;
}

export function SkeletonTable({
  rows = 4,
  columns = 4,
  label,
  className,
  ...props
}: SkeletonTableProps) {
  return (
    <div
      role={label ? "status" : undefined}
      className={cn(
        "space-y-2 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--card)] p-[var(--space-card)]",
        className
      )}
      {...props}
    >
      {label ? <span className="sr-only">{label}</span> : null}
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }, (_, column) => (
          <Skeleton key={`heading-${column}`} aria-hidden="true" className="h-3 w-2/3" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={`row-${row}`}
          className="grid gap-3 border-t border-[var(--border)] pt-2"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton key={`cell-${row}-${column}`} aria-hidden="true" className="h-3" />
          ))}
        </div>
      ))}
    </div>
  );
}
