"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Badge, type BadgeTone } from "./primitives";
import { cn } from "./cn";

/* -------------------------------------------------------------------------- */
/* Shared selection helper                                                    */
/* -------------------------------------------------------------------------- */

type CollectionSelectionMode = "none" | "single" | "multiple";

function useCollectionSelection(
  mode: CollectionSelectionMode,
  selectedKeys: Iterable<string> | undefined,
  defaultSelectedKeys: Iterable<string> | undefined,
  onSelectionChange: ((keys: Set<string>) => void) | undefined
) {
  const [uncontrolled, setUncontrolled] = React.useState<Set<string>>(
    () => new Set(defaultSelectedKeys ?? [])
  );
  const current = React.useMemo(
    () => (selectedKeys !== undefined ? new Set(selectedKeys) : uncontrolled),
    [selectedKeys, uncontrolled]
  );

  const toggleKey = React.useCallback(
    (id: string) => {
      if (mode === "none") return;
      const next = new Set(current);
      if (mode === "single") {
        next.clear();
        next.add(id);
      } else if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      if (selectedKeys === undefined) setUncontrolled(next);
      onSelectionChange?.(next);
    },
    [current, mode, onSelectionChange, selectedKeys]
  );

  return { selectedKeys: current, toggleKey };
}

function focusOption(
  options: HTMLElement[],
  index: number
) {
  if (options.length === 0) return;
  const bounded = Math.max(0, Math.min(options.length - 1, index));
  options[bounded]?.focus();
}

function getOptions(container: HTMLElement | null) {
  if (!container) return [] as HTMLElement[];
  return Array.from(
    container.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])')
  );
}

/* -------------------------------------------------------------------------- */
/* ListBox                                                                    */
/* -------------------------------------------------------------------------- */

export type ListBoxSelectionMode = "single" | "multiple";

interface ListBoxContextValue {
  selectionMode: CollectionSelectionMode;
  selectedKeys: Set<string>;
  toggleKey: (id: string) => void;
}

const ListBoxContext = React.createContext<ListBoxContextValue | null>(null);

function useListBoxContext() {
  const context = React.useContext(ListBoxContext);
  if (!context) {
    throw new Error("ListBoxItem and ListBoxSection must be rendered inside <ListBox>");
  }
  return context;
}

export interface ListBoxProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  selectionMode?: ListBoxSelectionMode;
  selectedKeys?: Iterable<string>;
  defaultSelectedKeys?: Iterable<string>;
  onSelectionChange?: (keys: Set<string>) => void;
}

/** Keyboard-navigable option list with single/multiple selection. */
export const ListBox = React.forwardRef<HTMLDivElement, ListBoxProps>(
  (
    {
      selectionMode,
      selectedKeys,
      defaultSelectedKeys,
      onSelectionChange,
      className,
      children,
      onKeyDown,
      onFocus,
      ...props
    },
    ref
  ) => {
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        containerRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    const mode: CollectionSelectionMode = selectionMode ?? "none";
    const collection = useCollectionSelection(
      mode,
      selectedKeys,
      defaultSelectedKeys,
      onSelectionChange
    );
    const context = React.useMemo<ListBoxContextValue>(
      () => ({ selectionMode: mode, ...collection }),
      [collection, mode]
    );

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;

      const options = getOptions(containerRef.current);
      if (options.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const inside =
        active && containerRef.current?.contains(active) ? options.indexOf(active) : -1;

      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          focusOption(options, inside + 1);
          break;
        case "ArrowUp":
          event.preventDefault();
          focusOption(options, inside - 1);
          break;
        case "Home":
          event.preventDefault();
          focusOption(options, 0);
          break;
        case "End":
          event.preventDefault();
          focusOption(options, options.length - 1);
          break;
        case "Enter":
        case " ":
          if (inside >= 0) {
            event.preventDefault();
            options[inside]?.click();
          }
          break;
        default:
          break;
      }
    };

    const handleFocus = (event: React.FocusEvent<HTMLDivElement>) => {
      onFocus?.(event);
      if (event.target === containerRef.current) {
        focusOption(getOptions(containerRef.current), 0);
      }
    };

    return (
      <ListBoxContext.Provider value={context}>
        <div
          ref={setRefs}
          role="listbox"
          tabIndex={0}
          aria-multiselectable={mode === "multiple" || undefined}
          data-orientation="vertical"
          className={cn(
            "ui-listbox flex max-h-80 flex-col gap-0.5 overflow-y-auto rounded-[var(--radius-lg)] border border-line bg-card p-1.5 text-foreground shadow-card outline-none",
            className
          )}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          {...props}
        >
          {children}
        </div>
      </ListBoxContext.Provider>
    );
  }
);
ListBox.displayName = "ListBox";

export interface ListBoxItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "id"> {
  /** Stable key used for selection. */
  id: string;
  /** Used when the parent has no `selectionMode`. */
  selected?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export const ListBoxItem = React.forwardRef<HTMLDivElement, ListBoxItemProps>(
  (
    { id, selected: selectedProp, disabled, className, children, onClick, onSelect, ...props },
    ref
  ) => {
    const context = useListBoxContext();
    const participates = context.selectionMode !== "none";
    const selected = participates
      ? context.selectedKeys.has(id)
      : (selectedProp ?? false);

    return (
      <div
        ref={ref}
        role="option"
        aria-selected={selected}
        aria-disabled={disabled || undefined}
        data-selected={selected || undefined}
        data-disabled={disabled || undefined}
        tabIndex={-1}
        className={cn(
          "ui-listbox__item flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm text-foreground outline-none transition-colors hover:bg-surface active:bg-secondary focus-visible:ring-2 focus-visible:ring-primary/20 data-[selected=true]:bg-primary-light data-[selected=true]:text-primary aria-disabled:pointer-events-none aria-disabled:opacity-40",
          className
        )}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented || disabled) return;
          if (participates) context.toggleKey(id);
          onSelect?.();
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
ListBoxItem.displayName = "ListBoxItem";

export interface ListBoxSectionProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
}

export const ListBoxSection = React.forwardRef<HTMLDivElement, ListBoxSectionProps>(
  ({ title, className, children, ...props }, ref) => (
    <div
      ref={ref}
      role="group"
      aria-label={title}
      className={cn("ui-listbox__section flex flex-col gap-0.5", className)}
      {...props}
    >
      {title ? (
        <div
          role="presentation"
          className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted"
        >
          {title}
        </div>
      ) : null}
      {children}
    </div>
  )
);
ListBoxSection.displayName = "ListBoxSection";

/* -------------------------------------------------------------------------- */
/* TagGroup / Tag                                                             */
/* -------------------------------------------------------------------------- */

export type TagGroupSelectionMode = "single" | "multiple";

interface TagGroupContextValue {
  selectionMode: CollectionSelectionMode;
  selectedKeys: Set<string>;
  toggleKey: (id: string) => void;
  onRemove?: (id: string) => void;
  removeLabel: string;
}

const TagGroupContext = React.createContext<TagGroupContextValue | null>(null);

function useTagGroupContext() {
  const context = React.useContext(TagGroupContext);
  if (!context) {
    throw new Error("Tag must be rendered inside <TagGroup>");
  }
  return context;
}

export interface TagGroupProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  /** Accessible name for the tag collection. */
  label: string;
  selectionMode?: TagGroupSelectionMode;
  selectedKeys?: Iterable<string>;
  defaultSelectedKeys?: Iterable<string>;
  onSelectionChange?: (keys: Set<string>) => void;
  /** When supplied, tags become dismissible and report their `id` here. */
  onRemove?: (id: string) => void;
  /** Shared accessible name for each tag's remove control. */
  removeLabel?: string;
}

/** Wraps a set of `Tag`s with optional selection and dismissal. */
export const TagGroup = React.forwardRef<HTMLDivElement, TagGroupProps>(
  (
    {
      label,
      selectionMode,
      selectedKeys,
      defaultSelectedKeys,
      onSelectionChange,
      onRemove,
      removeLabel = "Remove",
      className,
      children,
      onKeyDown,
      onFocus,
      ...props
    },
    ref
  ) => {
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        containerRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    const mode: CollectionSelectionMode = selectionMode ?? "none";
    const collection = useCollectionSelection(
      mode,
      selectedKeys,
      defaultSelectedKeys,
      onSelectionChange
    );
    const context = React.useMemo<TagGroupContextValue>(
      () => ({ selectionMode: mode, ...collection, onRemove, removeLabel }),
      [collection, mode, onRemove, removeLabel]
    );

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;

      const options = getOptions(containerRef.current);
      if (options.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const inside =
        active && containerRef.current?.contains(active) ? options.indexOf(active) : -1;

      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          event.preventDefault();
          focusOption(options, inside + 1);
          break;
        case "ArrowLeft":
        case "ArrowUp":
          event.preventDefault();
          focusOption(options, inside - 1);
          break;
        case "Home":
          event.preventDefault();
          focusOption(options, 0);
          break;
        case "End":
          event.preventDefault();
          focusOption(options, options.length - 1);
          break;
        case "Enter":
        case " ":
          if (inside >= 0) {
            event.preventDefault();
            options[inside]?.click();
          }
          break;
        case "Backspace":
        case "Delete": {
          if (inside < 0) break;
          event.preventDefault();
          const removeControl = options[inside]?.querySelector<HTMLElement>(
            "[data-tag-remove]"
          );
          removeControl?.click();
          break;
        }
        default:
          break;
      }
    };

    const handleFocus = (event: React.FocusEvent<HTMLDivElement>) => {
      onFocus?.(event);
      if (event.target === containerRef.current) {
        focusOption(getOptions(containerRef.current), 0);
      }
    };

    return (
      <TagGroupContext.Provider value={context}>
        <div
          ref={setRefs}
          role="listbox"
          aria-label={label}
          aria-multiselectable={mode === "multiple" || undefined}
          className={cn("ui-tag-group flex flex-wrap items-center gap-1.5", className)}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          {...props}
        >
          {children}
        </div>
      </TagGroupContext.Provider>
    );
  }
);
TagGroup.displayName = "TagGroup";

export interface TagProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "id"> {
  /** Stable key used for selection and removal. */
  id: string;
  tone?: BadgeTone;
  /** Used when the parent has no `selectionMode`. */
  selected?: boolean;
  disabled?: boolean;
  /** Makes just this tag dismissible (in addition to `TagGroup.onRemove`). */
  onRemove?: () => void;
  /** Accessible name for this tag's remove control. */
  removeLabel?: string;
  onSelect?: () => void;
}

/** Badge-styled, focusable tag with hover/pressed/focus-visible states. */
export const Tag = React.forwardRef<HTMLSpanElement, TagProps>(
  (
    {
      id,
      tone = "neutral",
      selected: selectedProp,
      disabled,
      onRemove,
      removeLabel,
      className,
      children,
      onClick,
      onKeyDown,
      onSelect,
      ...props
    },
    ref
  ) => {
    const context = useTagGroupContext();
    const [dismissed, setDismissed] = React.useState(false);
    const participates = context.selectionMode !== "none";
    const selected = participates
      ? context.selectedKeys.has(id)
      : (selectedProp ?? false);
    const removable = Boolean(onRemove || context.onRemove);

    if (dismissed) return null;

    const handleRemove = (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (disabled) return;
      setDismissed(true);
      if (onRemove) onRemove();
      else context.onRemove?.(id);
    };

    return (
      <Badge
        ref={ref}
        tone={tone}
        variant="soft"
        role="option"
        aria-selected={selected}
        aria-disabled={disabled || undefined}
        data-tag-id={id}
        data-selected={selected || undefined}
        data-dismissible={removable || undefined}
        tabIndex={disabled ? -1 : 0}
        className={cn(
          "ui-tag cursor-pointer outline-none transition-opacity hover:opacity-80 active:opacity-70 focus-visible:ring-2 focus-visible:ring-primary/20 data-[selected=true]:ring-2 data-[selected=true]:ring-primary/40 aria-disabled:pointer-events-none aria-disabled:opacity-40",
          className
        )}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented || disabled) return;
          if (participates) context.toggleKey(id);
          onSelect?.();
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!disabled && (event.key === "Delete" || event.key === "Backspace")) {
            event.preventDefault();
            event.stopPropagation();
            setDismissed(true);
            if (onRemove) onRemove();
            else context.onRemove?.(id);
          }
        }}
        {...props}
      >
        {children}
        {removable ? (
          <button
            type="button"
            data-tag-remove
            aria-label={removeLabel ?? `Remove ${typeof children === "string" ? children : id}`}
            disabled={disabled}
            onClick={handleRemove}
            className="ui-tag__remove -mr-0.5 grid size-4 shrink-0 place-items-center rounded-full text-current outline-none transition-opacity hover:opacity-70 active:opacity-50 focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-40"
          >
            <X size={11} aria-hidden />
          </button>
        ) : null}
      </Badge>
    );
  }
);
Tag.displayName = "Tag";
