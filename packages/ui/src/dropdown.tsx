"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Slot } from "@radix-ui/react-slot";
import { Check } from "lucide-react";
import { cn } from "./cn";

type Placement = "bottom-start" | "bottom-end" | "top-start" | "top-end";
type SelectionMode = "none" | "single" | "multiple";

interface DropdownContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  placement: Placement;
  selectionMode: SelectionMode;
  selectedKeys: Set<string>;
  toggleKey: (key: string) => void;
}

const DropdownContext = React.createContext<DropdownContextValue | null>(null);

function useDropdownContext() {
  const context = React.useContext(DropdownContext);
  if (!context) {
    throw new Error("Dropdown components must be rendered inside <Dropdown>");
  }
  return context;
}

function getMenuItems(container: HTMLElement | null) {
  if (!container) return [] as HTMLElement[];
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      '[role^="menuitem"]:not([aria-disabled="true"])',
    ),
  );
}

export interface DropdownProps {
  children: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: Placement;
  selectionMode?: SelectionMode;
  selectedKeys?: Iterable<string>;
  defaultSelectedKeys?: Iterable<string>;
  onSelectionChange?: (keys: Set<string>) => void;
}

export function Dropdown({
  children,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  placement = "bottom-start",
  selectionMode = "none",
  selectedKeys,
  defaultSelectedKeys,
  onSelectionChange,
}: DropdownProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const [uncontrolledKeys, setUncontrolledKeys] = React.useState<Set<string>>(
    () => new Set(defaultSelectedKeys ?? []),
  );
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);

  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const currentKeys = selectedKeys !== undefined
    ? new Set(selectedKeys)
    : uncontrolledKeys;

  const toggleKey = React.useCallback(
    (key: string) => {
      if (selectionMode === "none") return;
      const next = new Set(currentKeys);
      if (selectionMode === "single") {
        next.clear();
        next.add(key);
      } else if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      if (selectedKeys === undefined) setUncontrolledKeys(next);
      onSelectionChange?.(next);
    },
    [currentKeys, onSelectionChange, selectedKeys, selectionMode],
  );

  const context = React.useMemo<DropdownContextValue>(
    () => ({
      open,
      setOpen,
      triggerRef,
      contentRef,
      placement,
      selectionMode,
      selectedKeys: currentKeys,
      toggleKey,
    }),
    [open, setOpen, placement, selectionMode, currentKeys, toggleKey],
  );

  return <DropdownContext.Provider value={context}>{children}</DropdownContext.Provider>;
}

export interface DropdownTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
}

export const DropdownTrigger = React.forwardRef<HTMLButtonElement, DropdownTriggerProps>(
  ({ asChild = false, className, children, onClick, ...props }, forwardedRef) => {
    const context = useDropdownContext();
    const setRefs = React.useCallback(
      (node: HTMLButtonElement | null) => {
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
        context.triggerRef.current = node;
      },
      [context.triggerRef, forwardedRef],
    );
    const Component = asChild ? Slot : "button";

    return (
      <Component
        ref={setRefs}
        type={asChild ? undefined : "button"}
        aria-haspopup="menu"
        aria-expanded={context.open}
        data-state={context.open ? "open" : "closed"}
        className={cn("dropdown__trigger", className)}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          onClick?.(event);
          if (!event.defaultPrevented) context.setOpen(!context.open);
        }}
        {...props}
      >
        {children}
      </Component>
    );
  },
);
DropdownTrigger.displayName = "DropdownTrigger";

export interface DropdownContentProps {
  children: React.ReactNode;
  className?: string;
  /** Accessible label for the menu. */
  label?: string;
}

export function DropdownContent({ children, className, label }: DropdownContentProps) {
  const context = useDropdownContext();
  const [position, setPosition] = React.useState<React.CSSProperties>({
    position: "fixed",
    top: 0,
    left: 0,
    visibility: "hidden",
  });
  const typeahead = React.useRef<{ value: string; timer?: number }>({ value: "" });

  React.useLayoutEffect(() => {
    if (!context.open) return;
    const update = () => {
      const trigger = context.triggerRef.current;
      const content = context.contentRef.current;
      if (!trigger || !content) return;
      const triggerRect = trigger.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const gap = 6;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;

      const maxHeight = Math.max(160, viewportHeight - 16);
      const maxWidth = Math.max(160, viewportWidth - 16);
      let top = context.placement.startsWith("top")
        ? triggerRect.top - contentRect.height - gap
        : triggerRect.bottom + gap;
      let left = context.placement.endsWith("end")
        ? triggerRect.right - contentRect.width
        : triggerRect.left;

      if (top < 8) top = triggerRect.bottom + gap;
      if (top + contentRect.height > viewportHeight - 8) {
        top = Math.max(8, triggerRect.top - contentRect.height - gap);
      }
      left = Math.max(8, Math.min(left, viewportWidth - contentRect.width - 8));

      setPosition({
        position: "fixed",
        top,
        left,
        maxHeight,
        maxWidth,
        visibility: "visible",
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [context.open, context.placement, children]);

  React.useEffect(() => {
    if (!context.open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        context.contentRef.current?.contains(target) ||
        context.triggerRef.current?.contains(target) ||
        (target instanceof Element && target.closest("[data-dropdown-popover]"))
      ) {
        return;
      }
      context.setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [context]);

  React.useEffect(() => {
    if (!context.open) return;
    const focusFirst = () => {
      const items = getMenuItems(context.contentRef.current);
      (items[0] ?? context.contentRef.current)?.focus();
    };
    if (typeof window.requestAnimationFrame !== "function") {
      focusFirst();
      return;
    }
    const frame = window.requestAnimationFrame(focusFirst);
    return () => window.cancelAnimationFrame(frame);
  }, [context.open, context.contentRef]);

  React.useEffect(() => {
    const timer = typeahead.current.timer;
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  if (!context.open) return null;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = getMenuItems(context.contentRef.current);
    const activeIndex = items.indexOf(document.activeElement as HTMLElement);

    const focusIndex = (index: number) => {
      if (items.length === 0) return;
      items[(index + items.length) % items.length]?.focus();
    };

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusIndex(activeIndex + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusIndex(activeIndex - 1);
        break;
      case "Home":
        event.preventDefault();
        focusIndex(0);
        break;
      case "End":
        event.preventDefault();
        focusIndex(items.length - 1);
        break;
      case "Escape":
        event.preventDefault();
        context.setOpen(false);
        context.triggerRef.current?.focus();
        break;
      case "Tab":
        context.setOpen(false);
        break;
      default: {
        if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) break;
        const query = `${typeahead.current.value}${event.key}`.toLowerCase();
        typeahead.current.value = query;
        if (typeahead.current.timer !== undefined) {
          window.clearTimeout(typeahead.current.timer);
        }
        typeahead.current.timer = window.setTimeout(() => {
          typeahead.current.value = "";
        }, 500);
        const match = items.find((item) =>
          (item.textContent ?? "").trim().toLowerCase().startsWith(query),
        );
        match?.focus();
        break;
      }
    }
  };

  return createPortal(
    <div
      ref={context.contentRef}
      role="menu"
      aria-label={label}
      aria-orientation="vertical"
      data-dropdown-popover
      data-state="open"
      data-placement={context.placement}
      data-slot="dropdown-content"
      className={cn("dropdown__popover", className)}
      style={position}
      onKeyDown={onKeyDown}
    >
      <div className="dropdown__menu">{children}</div>
    </div>,
    document.body,
  );
}
DropdownContent.displayName = "DropdownContent";

export interface DropdownItemProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onSelect"> {
  /** Stable key used for single/multiple selection. */
  id?: string;
  icon?: React.ReactNode;
  description?: string;
  shortcut?: string;
  variant?: "default" | "danger";
  selected?: boolean;
  closeOnSelect?: boolean;
  onSelect?: () => void;
}

export const DropdownItem = React.forwardRef<HTMLButtonElement, DropdownItemProps>(
  (
    {
      id,
      icon,
      description,
      shortcut,
      variant = "default",
      selected: selectedProp,
      closeOnSelect = true,
      className,
      children,
      disabled,
      onClick,
      onSelect,
      ...props
    },
    ref,
  ) => {
    const context = useDropdownContext();
    const participates = context.selectionMode !== "none" && id !== undefined;
    const selected = participates
      ? context.selectedKeys.has(id)
      : (selectedProp ?? false);
    const role = context.selectionMode === "single"
      ? "menuitemradio"
      : context.selectionMode === "multiple"
        ? "menuitemcheckbox"
        : "menuitem";

    return (
      <button
        ref={ref}
        type="button"
        role={role}
        aria-checked={participates ? selected : undefined}
        aria-disabled={disabled || undefined}
        data-variant={variant}
        data-selected={selected || undefined}
        data-slot="dropdown-item"
        tabIndex={-1}
        className={cn("dropdown__item ui-dropdown-item", className)}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented || disabled) return;
          if (participates) context.toggleKey(id);
          onSelect?.();
          if (closeOnSelect) context.setOpen(false);
        }}
        {...props}
      >
        {icon ? <span className="dropdown__item-icon" aria-hidden>{icon}</span> : null}
        <span className="dropdown__item-text">
          <span className="dropdown__item-label">{children}</span>
          {description ? (
            <span className="dropdown__item-description">{description}</span>
          ) : null}
        </span>
        {shortcut ? <kbd className="kbd ml-1">{shortcut}</kbd> : null}
        {participates || selected ? (
          <span className="dropdown__item-indicator" aria-hidden>
            {selected ? <Check size={14} strokeWidth={2.5} /> : null}
          </span>
        ) : null}
      </button>
    );
  },
);
DropdownItem.displayName = "DropdownItem";

export interface DropdownSectionProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
}

export function DropdownSection({ title, className, children, ...props }: DropdownSectionProps) {
  return (
    <div role="group" aria-label={title} className={cn("dropdown__section", className)} {...props}>
      {title ? <div className="dropdown__label" role="presentation">{title}</div> : null}
      {children}
    </div>
  );
}

export function DropdownSeparator({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="separator"
      className={cn("dropdown__separator", className)}
      {...props}
    />
  );
}
