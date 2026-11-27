"use client";

import * as React from "react";
import { Check, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { cn } from "./cn";

interface AccordionContextValue {
  expandedKeys: string[];
  toggle: (key: string) => void;
  selectionMode: "single" | "multiple";
  isDisabled: boolean;
  baseId: string;
}

const AccordionContext = React.createContext<AccordionContextValue | null>(null);

function useAccordionContext() {
  const context = React.useContext(AccordionContext);
  if (!context) {
    throw new Error("AccordionItem must be rendered inside <Accordion>");
  }
  return context;
}

export interface AccordionProps extends React.HTMLAttributes<HTMLDivElement> {
  expandedKeys?: string[];
  defaultExpandedKeys?: string[];
  onExpandedChange?: (keys: string[]) => void;
  selectionMode?: "single" | "multiple";
  isDisabled?: boolean;
}

export const Accordion = React.forwardRef<HTMLDivElement, AccordionProps>(
  (
    {
      expandedKeys,
      defaultExpandedKeys = [],
      onExpandedChange,
      selectionMode = "single",
      isDisabled = false,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState<string[]>(
      () => defaultExpandedKeys
    );
    const current = expandedKeys ?? uncontrolled;
    const baseId = React.useId();

    const toggle = React.useCallback(
      (key: string) => {
        const next = new Set(current);
        if (next.has(key)) {
          next.delete(key);
        } else {
          if (selectionMode === "single") next.clear();
          next.add(key);
        }
        const result = Array.from(next);
        if (expandedKeys === undefined) setUncontrolled(result);
        onExpandedChange?.(result);
      },
      [current, expandedKeys, onExpandedChange, selectionMode]
    );

    const context = React.useMemo<AccordionContextValue>(
      () => ({ expandedKeys: current, toggle, selectionMode, isDisabled, baseId }),
      [current, toggle, selectionMode, isDisabled, baseId]
    );

    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      const triggers = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>(
          "[data-accordion-trigger]:not(:disabled)"
        )
      );
      if (triggers.length === 0) return;
      const activeIndex = triggers.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex: number | undefined;
      if (event.key === "ArrowDown") nextIndex = activeIndex + 1;
      else if (event.key === "ArrowUp") nextIndex = activeIndex - 1;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = triggers.length - 1;
      if (nextIndex === undefined) return;
      event.preventDefault();
      triggers[(nextIndex + triggers.length) % triggers.length]?.focus();
    };

    return (
      <AccordionContext.Provider value={context}>
        <div
          ref={ref}
          data-selection-mode={selectionMode}
          data-disabled={isDisabled || undefined}
          className={cn("ui-accordion flex flex-col", className)}
          {...props}
          onKeyDown={(event) => {
            props.onKeyDown?.(event);
            if (!event.defaultPrevented) onKeyDown(event);
          }}
        >
          {children}
        </div>
      </AccordionContext.Provider>
    );
  }
);
Accordion.displayName = "Accordion";

export interface AccordionItemProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  /** Stable key used for expansion state. */
  value?: string;
  id?: string;
  isDisabled?: boolean;
  triggerClassName?: string;
}

export const AccordionItem = React.forwardRef<HTMLDivElement, AccordionItemProps>(
  (
    {
      title,
      description,
      icon,
      value,
      id,
      isDisabled = false,
      triggerClassName,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const context = useAccordionContext();
    const generatedId = React.useId();
    const itemKey = value ?? id ?? generatedId;
    const expanded = context.expandedKeys.includes(itemKey);
    const disabled = Boolean(isDisabled || context.isDisabled);
    const triggerId = `${context.baseId}-trigger-${itemKey}`;
    const contentId = `${context.baseId}-panel-${itemKey}`;

    return (
      <div
        ref={ref}
        data-expanded={expanded || undefined}
        data-state={expanded ? "expanded" : "collapsed"}
        className={cn(
          "ui-accordion__item border-b border-line last:border-b-0",
          className
        )}
        {...props}
      >
        <button
          type="button"
          data-accordion-trigger
          id={triggerId}
          aria-expanded={expanded}
          aria-controls={contentId}
          data-expanded={expanded || undefined}
          disabled={disabled}
          className={cn(
            "ui-accordion__trigger flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-3 text-left text-sm font-semibold text-foreground outline-none transition-colors hover:bg-surface active:bg-secondary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:pointer-events-none disabled:opacity-50",
            triggerClassName
          )}
          onClick={() => context.toggle(itemKey)}
        >
          {icon ? (
            <span className="shrink-0 text-muted" aria-hidden>
              {icon}
            </span>
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate">{title}</span>
            {description ? (
              <span className="text-xs font-normal text-muted">{description}</span>
            ) : null}
          </span>
          {expanded ? (
            <ChevronUp size={16} className="shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden />
          )}
        </button>
        <div
          id={contentId}
          role="region"
          aria-labelledby={triggerId}
          data-expanded={expanded || undefined}
          hidden={!expanded}
          className="ui-accordion__content px-3 pb-3 text-sm leading-relaxed text-muted"
        >
          {children}
        </div>
      </div>
    );
  }
);
AccordionItem.displayName = "AccordionItem";

export interface DisclosureProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title" | "onChange"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Stable key used by `DisclosureGroup`. */
  value?: string;
  isOpen?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  isDisabled?: boolean;
  triggerClassName?: string;
}

/** Standalone single section; also composable inside `DisclosureGroup`. */
export const Disclosure = React.forwardRef<HTMLDivElement, DisclosureProps>(
  (
    {
      title,
      description,
      value,
      isOpen,
      defaultOpen = false,
      onOpenChange,
      isDisabled = false,
      triggerClassName,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState(defaultOpen);
    const open = isOpen ?? uncontrolled;
    const generatedId = React.useId();
    const itemKey = value ?? generatedId;
    const triggerId = `${itemKey}-disclosure-trigger`;
    const contentId = `${itemKey}-disclosure-panel`;

    const setOpen = (next: boolean) => {
      if (isOpen === undefined) setUncontrolled(next);
      onOpenChange?.(next);
    };

    return (
      <div
        ref={ref}
        data-expanded={open || undefined}
        data-state={open ? "expanded" : "collapsed"}
        className={cn("ui-disclosure flex flex-col", className)}
        {...props}
      >
        <button
          type="button"
          id={triggerId}
          aria-expanded={open}
          aria-controls={contentId}
          data-expanded={open || undefined}
          disabled={isDisabled}
          className={cn(
            "ui-disclosure__trigger flex w-full items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-3 text-left text-sm font-semibold text-foreground outline-none transition-colors hover:bg-surface active:bg-secondary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:pointer-events-none disabled:opacity-50",
            triggerClassName
          )}
          onClick={() => setOpen(!open)}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate">{title}</span>
            {description ? (
              <span className="text-xs font-normal text-muted">{description}</span>
            ) : null}
          </span>
          {open ? (
            <ChevronUp size={16} className="shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden />
          )}
        </button>
        <div
          id={contentId}
          role="region"
          aria-labelledby={triggerId}
          data-expanded={open || undefined}
          hidden={!open}
          className="ui-disclosure__content px-3 pb-3 text-sm leading-relaxed text-muted"
        >
          {children}
        </div>
      </div>
    );
  }
);
Disclosure.displayName = "Disclosure";

export interface DisclosureGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
  selectionMode?: "single" | "multiple";
  isDisabled?: boolean;
  label?: string;
}

export const DisclosureGroup = React.forwardRef<HTMLDivElement, DisclosureGroupProps>(
  (
    {
      value,
      defaultValue = [],
      onValueChange,
      selectionMode = "multiple",
      isDisabled = false,
      label,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState<string[]>(() => defaultValue);
    const current = value ?? uncontrolled;
    const expanded = selectionMode === "single" ? current.slice(0, 1) : current;

    const setForKey = (key: string, open: boolean) => {
      const next = new Set(expanded);
      if (open) {
        if (selectionMode === "single") next.clear();
        next.add(key);
      } else {
        next.delete(key);
      }
      const result = Array.from(next);
      if (value === undefined) setUncontrolled(result);
      onValueChange?.(result);
    };

    return (
      <div
        ref={ref}
        role="group"
        aria-label={label}
        data-selection-mode={selectionMode}
        data-disabled={isDisabled || undefined}
        className={cn("ui-disclosure-group flex flex-col", className)}
        {...props}
      >
        {React.Children.map(children, (child) => {
          if (!React.isValidElement<DisclosureProps>(child)) return child;
          const childValue = child.props.value;
          return React.cloneElement(child, {
            isOpen:
              typeof childValue === "string"
                ? expanded.includes(childValue)
                : child.props.isOpen,
            onOpenChange: (open: boolean) => {
              child.props.onOpenChange?.(open);
              if (typeof childValue === "string") setForKey(childValue, open);
            },
            isDisabled: Boolean(child.props.isDisabled || isDisabled),
          });
        })}
      </div>
    );
  }
);
DisclosureGroup.displayName = "DisclosureGroup";

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  icon?: React.ReactNode;
  iconPosition?: "start" | "end";
  isExternal?: boolean;
  isDisabled?: boolean;
}

export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(
  (
    {
      href,
      icon,
      iconPosition = "start",
      isExternal = false,
      isDisabled = false,
      target,
      rel,
      className,
      children,
      onClick,
      tabIndex,
      ...props
    },
    ref
  ) => (
    <a
      ref={ref}
      href={href}
      target={target ?? (isExternal ? "_blank" : undefined)}
      rel={rel ?? (isExternal ? "noopener noreferrer" : undefined)}
      aria-disabled={isDisabled || undefined}
      tabIndex={isDisabled ? -1 : tabIndex}
      className={cn(
        "ui-link inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] text-sm font-medium text-primary outline-none transition-colors hover:text-primary-hover hover:underline active:text-primary focus-visible:ring-2 focus-visible:ring-primary/20 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-disabled:no-underline",
        className
      )}
      onClick={(event) => {
        if (isDisabled) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      {...props}
    >
      {icon && iconPosition === "start" ? (
        <span className="shrink-0" aria-hidden>
          {icon}
        </span>
      ) : null}
      {children}
      {isExternal ? <ExternalLink size={12} className="shrink-0" aria-hidden /> : null}
      {icon && iconPosition === "end" ? (
        <span className="shrink-0" aria-hidden>
          {icon}
        </span>
      ) : null}
    </a>
  )
);
Link.displayName = "Link";

export interface StepperStep {
  id: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
}

export interface StepperProps extends React.HTMLAttributes<HTMLOListElement> {
  steps: StepperStep[];
  /** Zero-based index of the active step. */
  currentStep?: number;
  /** Overrides `currentStep` when a matching step id exists. */
  activeId?: string;
  orientation?: "horizontal" | "vertical";
  variant?: "numeric" | "icon" | "bullet";
}

export function Stepper({
  steps,
  currentStep = 0,
  activeId,
  orientation = "horizontal",
  variant = "numeric",
  className,
  ...props
}: StepperProps) {
  const resolvedIndex =
    activeId !== undefined
      ? Math.max(0, steps.findIndex((step) => step.id === activeId))
      : Math.max(0, Math.min(steps.length - 1, currentStep));

  return (
    <ol
      data-orientation={orientation}
      data-variant={variant}
      className={cn(
        "ui-stepper flex list-none p-0",
        orientation === "horizontal" ? "flex-row items-start" : "flex-col",
        className
      )}
      {...props}
    >
      {steps.map((step, index) => {
        const state =
          index < resolvedIndex ? "completed" : index === resolvedIndex ? "current" : "upcoming";
        const isLast = index === steps.length - 1;
        const markerBase = cn(
          "inline-flex shrink-0 items-center justify-center rounded-full",
          variant === "bullet" ? "size-2.5" : "size-7 text-xs font-semibold"
        );
        const markerState =
          state === "upcoming"
            ? variant === "bullet"
              ? "border border-line bg-card"
              : "border border-line bg-secondary text-muted"
            : "bg-primary text-primary-contrast";
        const markerContent =
          variant === "bullet"
            ? null
            : state === "completed"
              ? <Check size={13} aria-hidden />
              : variant === "icon"
                ? (step.icon ?? index + 1)
                : index + 1;

        return (
          <li
            key={step.id}
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
            className={cn(
              "ui-stepper__item flex min-w-0",
              orientation === "horizontal"
                ? "flex-1 flex-col gap-2 pr-3 last:pr-0"
                : "gap-3 pb-4 last:pb-0"
            )}
          >
            <div
              className={cn(
                "flex items-center",
                orientation === "vertical" && "flex-col self-stretch"
              )}
            >
              <span
                aria-hidden
                className={cn(
                  markerBase,
                  markerState,
                  state === "current" && "ring-2 ring-primary/20"
                )}
              >
                {markerContent}
              </span>
              {!isLast ? (
                <span
                  aria-hidden
                  className={cn(
                    "bg-line",
                    orientation === "horizontal" ? "mx-2 h-px flex-1" : "my-1 w-px flex-1"
                  )}
                />
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span
                className={cn(
                  "text-xs font-semibold",
                  state === "upcoming" ? "text-muted" : "text-foreground"
                )}
              >
                {step.label}
              </span>
              {step.description ? (
                <span className="text-xs leading-relaxed text-muted">{step.description}</span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
Stepper.displayName = "Stepper";
