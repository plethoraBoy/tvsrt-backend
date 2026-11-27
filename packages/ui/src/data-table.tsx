"use client";

import * as React from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "./cn";
import { Pagination } from "./pagination";
import { CloseButton } from "./buttons-extra";
import { controlInputClassName } from "./primitives";

export type DataTableSortDirection = "asc" | "desc";

export interface DataTableSortState {
  columnId: string;
  direction: DataTableSortDirection;
}

export interface DataTableFilterOption {
  label: string;
  value: string;
}

export interface DataTableFilter<T> {
  id: string;
  label: string;
  options: readonly DataTableFilterOption[];
  /** Controlled value. An empty string means "all". */
  value?: string;
  onChange?: (value: string) => void;
  /** Used when the filter is managed internally by the table. */
  getValue?: (row: T) => string;
}

export interface DataTableColumn<T> {
  id: string;
  header: React.ReactNode;
  cell: (row: T, index: number) => React.ReactNode;
  /** Plain-text representation used for global search and sorting. */
  value?: (row: T) => string | number | null | undefined;
  sortable?: boolean;
  /** Defaults to true when `value` is provided. */
  searchable?: boolean;
  align?: "left" | "center" | "right";
  width?: string;
  minWidth?: string;
  nowrap?: boolean;
  headerClassName?: string;
  cellClassName?: string;
}

export interface DataTableSearchProps {
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  label?: string;
}

export interface DataTablePaginationProps {
  /** Provide the page controls from a server-side data source. */
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  disabled?: boolean;
  pageSizeOptions?: readonly number[];
  /** Hide the whole footer when there is only one page. Defaults to false. */
  hideWhenSinglePage?: boolean;
}

export interface DataTableLabels {
  search?: string;
  searchPlaceholder?: string;
  clearSearch?: string;
  filter?: string;
  all?: string;
  rowsPerPage?: string;
  showing?: (from: number, to: number, total: number) => string;
  previousPage?: string;
  nextPage?: string;
  pagination?: string;
  sortAscending?: string;
  sortDescending?: string;
}

export interface DataTableProps<T> {
  data: readonly T[];
  columns: readonly DataTableColumn<T>[];
  getRowId: (row: T, index: number) => string;
  /** Accessible name for the scrollable table region. */
  ariaLabel: string;
  search?: DataTableSearchProps | false;
  filters?: readonly DataTableFilter<T>[];
  sort?: {
    value?: DataTableSortState | null;
    onChange?: (value: DataTableSortState | null) => void;
  };
  pagination?: DataTablePaginationProps;
  /** Extra controls rendered on the right side of the toolbar. */
  toolbar?: React.ReactNode;
  loading?: boolean;
  emptyLabel?: string;
  rowClassName?: (row: T) => string;
  onRowClick?: (row: T) => void;
  labels?: DataTableLabels;
  className?: string;
}

const DEFAULT_PAGE_SIZES = [10, 25, 50, 100] as const;

const defaultLabels: Required<Omit<DataTableLabels, "showing">> & {
  showing: (from: number, to: number, total: number) => string;
} = {
  search: "Search",
  searchPlaceholder: "Search…",
  clearSearch: "Clear search",
  filter: "Filter",
  all: "All",
  rowsPerPage: "Rows per page",
  showing: (from, to, total) => `${from}–${to} of ${total}`,
  previousPage: "Previous page",
  nextPage: "Next page",
  pagination: "Table pagination",
  sortAscending: "Sort ascending",
  sortDescending: "Sort descending",
};

function alignClass(align: DataTableColumn<unknown>["align"]): string {
  if (align === "right") return "text-right justify-end";
  if (align === "center") return "text-center justify-center";
  return "text-left justify-start";
}

function compareValues(
  left: string | number | null | undefined,
  right: string | number | null | undefined,
  direction: DataTableSortDirection
): number {
  if (left === right) return 0;
  if (left === null || left === undefined || left === "") return 1;
  if (right === null || right === undefined || right === "") return -1;
  const result =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
  return direction === "asc" ? result : -result;
}

/**
 * Shared POS data table: consistent header/cell alignment, global search,
 * per-column filters, clickable sorting and 10/25/50/100 pagination.
 *
 * Works entirely client-side by default. Pass controlled `search`, `filters`,
 * `sort` and `pagination` values to drive a server-side data source.
 */
export function DataTable<T>({
  data,
  columns,
  getRowId,
  ariaLabel,
  search,
  filters = [],
  sort,
  pagination,
  toolbar,
  loading = false,
  emptyLabel = "Nothing to show yet",
  rowClassName,
  onRowClick,
  labels,
  className,
}: DataTableProps<T>) {
  const searchId = React.useId();
  const resolvedLabels = { ...defaultLabels, ...labels };
  const [internalSearch, setInternalSearch] = React.useState("");
  const [internalFilters, setInternalFilters] = React.useState<Record<string, string>>({});
  const [internalSort, setInternalSort] = React.useState<DataTableSortState | null>(null);
  const [internalPage, setInternalPage] = React.useState(1);
  const [internalPageSize, setInternalPageSize] = React.useState<number>(DEFAULT_PAGE_SIZES[0]);

  const searchValue = search === false ? "" : (search?.value ?? internalSearch);
  const sortValue = sort?.value !== undefined ? sort.value : internalSort;
  const isServerPaged = Boolean(pagination?.onPageChange || pagination?.onPageSizeChange);
  const page = pagination?.page ?? internalPage;
  const pageSize = pagination?.pageSize ?? internalPageSize;
  const pageSizeOptions = pagination?.pageSizeOptions ?? DEFAULT_PAGE_SIZES;
  const total = pagination?.total ?? data.length;

  const searchableColumns = columns.filter(
    (column) => column.value && column.searchable !== false
  );

  const setPage = React.useCallback(
    (next: number) => {
      if (pagination?.onPageChange) pagination.onPageChange(next);
      else setInternalPage(next);
    },
    [pagination]
  );

  const setSearch = React.useCallback(
    (value: string) => {
      if (search && search.onChange) search.onChange(value);
      else setInternalSearch(value);
      setPage(1);
    },
    [search, setPage]
  );

  const setFilter = React.useCallback(
    (filter: DataTableFilter<T>, value: string) => {
      if (filter.onChange) filter.onChange(value);
      else setInternalFilters((current) => ({ ...current, [filter.id]: value }));
      setPage(1);
    },
    [setPage]
  );

  const toggleSort = React.useCallback(
    (column: DataTableColumn<T>) => {
      if (!column.sortable) return;
      const next: DataTableSortState | null =
        sortValue?.columnId === column.id
          ? sortValue.direction === "asc"
            ? { columnId: column.id, direction: "desc" }
            : null
          : { columnId: column.id, direction: "asc" };
      if (sort?.onChange) sort.onChange(next);
      else setInternalSort(next);
      setPage(1);
    },
    [sort, setPage, sortValue]
  );

  const setSize = React.useCallback(
    (value: number) => {
      if (pagination?.onPageSizeChange) pagination.onPageSizeChange(value);
      else setInternalPageSize(value);
      setPage(1);
    },
    [pagination, setPage]
  );

  const rows = React.useMemo(() => {
    let result = [...data];
    if (isServerPaged) return result;
    const query = searchValue.trim().toLocaleLowerCase();

    if (query) {
      const terms = query.split(/\s+/);
      result = result.filter((row) => {
        const haystack = searchableColumns
          .map((column) => column.value?.(row) ?? "")
          .join(" ")
          .toLocaleLowerCase();
        return terms.every((term) => haystack.includes(term));
      });
    }

    for (const filter of filters) {
      const active = filter.value ?? internalFilters[filter.id] ?? "";
      if (!active || !filter.getValue) continue;
      result = result.filter((row) => filter.getValue?.(row) === active);
    }

    if (sortValue && !isServerPaged) {
      const column = columns.find((entry) => entry.id === sortValue.columnId);
      if (column?.value) {
        result.sort((left, right) =>
          compareValues(column.value?.(left), column.value?.(right), sortValue.direction)
        );
      }
    }

    return result;
  }, [columns, data, filters, internalFilters, isServerPaged, searchValue, searchableColumns, sortValue]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const pageRows = isServerPaged ? rows : rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const showToolbar = search !== false || filters.length > 0 || Boolean(toolbar);
  const showFooter = pagination?.hideWhenSinglePage === true ? totalPages > 1 : true;
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(total, safePage * pageSize);

  return (
    <div className={cn("ui-datatable space-y-3", className)}>
      {showToolbar ? (
        <div className="ui-datatable__toolbar flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
            {search !== false ? (
              <div className="min-w-[12rem] flex-1 sm:max-w-xs">
                <label className="sr-only" htmlFor={searchId}>
                  {resolvedLabels.search}
                </label>
                <div className="relative">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                    aria-hidden
                  />
                  <input
                    id={searchId}
                    type="search"
                    className={cn(controlInputClassName, "h-[var(--input-height)] pl-9 pr-9")}
                    placeholder={search?.placeholder ?? resolvedLabels.searchPlaceholder}
                    value={searchValue}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  {searchValue ? (
                    <CloseButton
                      label={resolvedLabels.clearSearch}
                      variant="ghost"
                      size="sm"
                      className="absolute right-2 top-1/2 -translate-y-1/2"
                      onClick={() => setSearch("")}
                    />
                  ) : null}
                </div>
              </div>
            ) : null}

            {filters.map((filter) => {
              const value = filter.value ?? internalFilters[filter.id] ?? "";
              const filterId = `${searchId}-${filter.id}`;
              return (
                <div key={filter.id} className="min-w-[9rem] max-w-full flex-1 sm:max-w-48">
                  <label className="field-label" htmlFor={filterId}>
                    {filter.label}
                  </label>
                  <select
                    id={filterId}
                    className={cn(controlInputClassName, "h-[var(--input-height)]")}
                    value={value}
                    onChange={(event) => setFilter(filter, event.target.value)}
                  >
                    <option value="">{resolvedLabels.all}</option>
                    {filter.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
          {toolbar ? <div className="flex shrink-0 items-center gap-2">{toolbar}</div> : null}
        </div>
      ) : null}

      <div
        className="ui-table-wrap table-wrap min-w-0 max-w-full overflow-x-auto overscroll-x-contain"
        role="region"
        aria-label={ariaLabel}
        aria-busy={loading || undefined}
        tabIndex={0}
      >
        <table className="table ui-datatable__table min-w-full">
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sortValue?.columnId === column.id ? sortValue.direction : null;
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={
                      active === "asc"
                        ? "ascending"
                        : active === "desc"
                          ? "descending"
                          : undefined
                    }
                    style={{ width: column.width, minWidth: column.minWidth }}
                    className={cn(
                      "ui-datatable__header",
                      alignClass(column.align),
                      column.headerClassName
                    )}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        className="inline-flex min-h-6 w-full items-center gap-1.5 rounded-[var(--radius-md)] outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/20"
                        onClick={() => toggleSort(column)}
                        aria-label={`${String(column.header)} ${
                          active === "asc"
                            ? resolvedLabels.sortDescending
                            : resolvedLabels.sortAscending
                        }`}
                      >
                        <span className={cn("min-w-0 flex-1", alignClass(column.align))}>
                          {column.header}
                        </span>
                        {active === "asc" ? (
                          <ChevronUp size={13} className="shrink-0 text-primary" aria-hidden />
                        ) : active === "desc" ? (
                          <ChevronDown size={13} className="shrink-0 text-primary" aria-hidden />
                        ) : (
                          <ChevronsUpDown size={13} className="shrink-0 text-muted" aria-hidden />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, index) => (
              <tr
                key={getRowId(row, index)}
                className={cn(onRowClick && "cursor-pointer", rowClassName?.(row))}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={cn(
                      "ui-datatable__cell",
                      alignClass(column.align),
                      column.nowrap && "whitespace-nowrap",
                      column.cellClassName
                    )}
                  >
                    {column.cell(row, index)}
                  </td>
                ))}
              </tr>
            ))}
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-8 text-center text-muted">
                  {emptyLabel}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {showFooter ? (
        <div className="ui-datatable__footer flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-muted tabular-nums">
          <span>{resolvedLabels.showing(from, to, total)}</span>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
            <label className="flex items-center gap-2 whitespace-nowrap">
              <span>{resolvedLabels.rowsPerPage}</span>
              <select
                className={cn(controlInputClassName, "h-9 w-16 tabular-nums")}
                value={pageSize}
                disabled={pagination?.disabled}
                onChange={(event) => setSize(Number(event.target.value))}
                aria-label={resolvedLabels.rowsPerPage}
              >
                {pageSizeOptions.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <Pagination
              page={safePage}
              totalPages={totalPages}
              onPageChange={setPage}
              disabled={pagination?.disabled}
              label={resolvedLabels.pagination}
              previousLabel={resolvedLabels.previousPage}
              nextLabel={resolvedLabels.nextPage}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
