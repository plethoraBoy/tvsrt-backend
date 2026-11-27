import * as React from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";

export interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  label?: string;
  previousLabel?: string;
  nextLabel?: string;
  disabled?: boolean;
  siblings?: number;
  className?: string;
}

function pageItems(page: number, totalPages: number, siblings: number): (number | "ellipsis")[] {
  const pages = new Set<number>([1, totalPages]);
  for (let i = Math.max(2, page - siblings); i <= Math.min(totalPages - 1, page + siblings); i += 1) {
    pages.add(i);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: (number | "ellipsis")[] = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (index > 0 && previous !== undefined && value - previous > 1) result.push("ellipsis");
    result.push(value);
  });
  return result;
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  label = "Pagination",
  previousLabel = "Previous page",
  nextLabel = "Next page",
  disabled = false,
  siblings = 1,
  className,
}: PaginationProps) {
  const safeTotal = Math.max(1, totalPages);
  const safePage = Math.max(1, Math.min(page, safeTotal));

  return (
    <nav
      aria-label={label}
      className={cn("ui-pagination flex min-w-0 flex-wrap items-center gap-1", className)}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={previousLabel}
        disabled={disabled || safePage <= 1}
        onClick={() => onPageChange(safePage - 1)}
        className="ui-pagination__button"
      >
        <ChevronLeft size={16} aria-hidden />
      </Button>
      {pageItems(safePage, safeTotal, siblings).map((item, index) =>
        item === "ellipsis" ? (
          <span
            key={`ellipsis-${index}`}
            className="ui-pagination__ellipsis grid size-8 place-items-center text-muted"
            aria-hidden
          >
            <MoreHorizontal size={16} />
          </span>
        ) : (
          <Button
            key={item}
            type="button"
            variant={item === safePage ? "primary" : "ghost"}
            size="icon-sm"
            aria-label={`Page ${item}`}
            aria-current={item === safePage ? "page" : undefined}
            onClick={() => onPageChange(item)}
            className="ui-pagination__button"
          >
            {item}
          </Button>
        )
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={nextLabel}
        disabled={disabled || safePage >= safeTotal}
        onClick={() => onPageChange(safePage + 1)}
        className="ui-pagination__button"
      >
        <ChevronRight size={16} aria-hidden />
      </Button>
    </nav>
  );
}
