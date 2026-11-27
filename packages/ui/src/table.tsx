import * as React from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "./cn";

export interface TableProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "primary" | "secondary";
}

/** Card-style wrapper with a horizontal scroll container. */
export function Table({
  variant = "primary",
  className,
  children,
  ...props
}: TableProps) {
  return (
    <div
      data-variant={variant}
      className={cn(
        "ui-table min-w-0 max-w-full overflow-hidden rounded-[var(--radius-lg)] border border-line",
        variant === "primary" ? "bg-card shadow-card" : "bg-transparent",
        className
      )}
      {...props}
    >
      <div className="ui-table__scroll-container min-w-0 max-w-full w-full overflow-x-auto overscroll-x-contain">
        {children}
      </div>
    </div>
  );
}

export const TableContent = React.forwardRef<
  HTMLTableElement,
  React.TableHTMLAttributes<HTMLTableElement>
>(({ className, ...props }, ref) => (
  <table
    ref={ref}
    className={cn("ui-table__content min-w-full w-full border-separate border-spacing-0 text-sm", className)}
    {...props}
  />
));
TableContent.displayName = "TableContent";

export const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("ui-table__header", className)} {...props} />
));
TableHeader.displayName = "TableHeader";

export interface TableColumnProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  allowsSorting?: boolean;
  sortDirection?: "ascending" | "descending";
}

export const TableColumn = React.forwardRef<HTMLTableCellElement, TableColumnProps>(
  ({ className, allowsSorting, sortDirection, children, ...props }, ref) => (
    <th
      ref={ref}
      scope="col"
      aria-sort={
        sortDirection === "ascending"
          ? "ascending"
          : sortDirection === "descending"
            ? "descending"
            : undefined
      }
      data-allows-sorting={allowsSorting || undefined}
      className={cn("ui-table__column", allowsSorting && "cursor-pointer", className)}
      {...props}
    >
      <span className="inline-flex items-center gap-2">
        {children}
        {allowsSorting ? (
          <span className="ui-table__sort-indicator text-muted" aria-hidden>
            {sortDirection === "ascending" ? (
              <ChevronUp size={13} />
            ) : sortDirection === "descending" ? (
              <ChevronDown size={13} />
            ) : (
              <ChevronsUpDown size={13} />
            )}
          </span>
        ) : null}
      </span>
    </th>
  )
);
TableColumn.displayName = "TableColumn";

export const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody ref={ref} className={cn("ui-table__body", className)} {...props} />
));
TableBody.displayName = "TableBody";

export interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  selected?: boolean;
  disabled?: boolean;
}

export const TableRow = React.forwardRef<HTMLTableRowElement, TableRowProps>(
  ({ className, selected, disabled, ...props }, ref) => (
    <tr
      ref={ref}
      aria-selected={selected || undefined}
      aria-disabled={disabled || undefined}
      data-selected={selected || undefined}
      className={cn("ui-table__row", className)}
      {...props}
    />
  )
);
TableRow.displayName = "TableRow";

export const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td ref={ref} className={cn("ui-table__cell", className)} {...props} />
));
TableCell.displayName = "TableCell";

export const TableFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "ui-table__footer flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3",
        className
      )}
      {...props}
    />
  )
);
TableFooter.displayName = "TableFooter";

/** Sortable header helper that renders its own direction indicator. */
export function SortableColumnHeader({
  sortDirection,
  children,
  className,
}: {
  sortDirection?: "ascending" | "descending";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      {children}
      {sortDirection === "ascending" ? (
        <ChevronUp size={13} aria-hidden />
      ) : sortDirection === "descending" ? (
        <ChevronDown size={13} aria-hidden />
      ) : (
        <ChevronsUpDown size={13} className="text-muted" aria-hidden />
      )}
    </span>
  );
}
