"use client";

import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { cn } from "./cn";

type Orientation = "horizontal" | "vertical";
type Variant = "primary" | "secondary";
type Align = "start" | "center" | "end";

/** Production default, kept unchanged when the user has no saved override. */
const DEFAULT_ALIGN: Align = "center";

/**
 * The theme engine paints an explicit-only marker on <html>. It must be a
 * separate attribute: `data-align` is also written with the registry default
 * ("start") even when the user saved nothing, so reading it would flip every
 * production Tabs away from the centre default.
 */
const ROOT_ALIGN_ATTRIBUTE = "data-tabs-alignment";

function readRootAlign(): Align | undefined {
  if (typeof document === "undefined") return undefined;
  const value = document.documentElement.getAttribute(ROOT_ALIGN_ATTRIBUTE);
  return value === "start" || value === "center" || value === "end" ? value : undefined;
}

interface TabsContextValue {
  value: string;
  setValue: (value: string) => void;
  orientation: Orientation;
  variant: Variant;
  align: Align;
  baseId: string;
  // Only triggers whose panel is actually rendered may advertise aria-controls.
  panelValues: readonly string[];
  registerPanel: (value: string) => () => void;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

function useTabsContext() {
  const context = React.useContext(TabsContext);
  if (!context) {
    throw new Error("Tabs components must be rendered inside <Tabs>");
  }
  return context;
}

export interface TabsProps {
  children: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  orientation?: Orientation;
  variant?: Variant;
  align?: Align;
  className?: string;
}

export function Tabs({
  children,
  value: controlledValue,
  defaultValue = "",
  onValueChange,
  orientation = "horizontal",
  variant = "primary",
  align: explicitAlign,
  className,
}: TabsProps) {
  const [rootAlign, setRootAlign] = React.useState<Align | undefined>(undefined);

  // Read after mount (hydration-safe) and follow runtime theme changes.
  React.useEffect(() => {
    const sync = () => setRootAlign(readRootAlign());
    sync();
    const root = document.documentElement;
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: [ROOT_ALIGN_ATTRIBUTE] });
    return () => observer.disconnect();
  }, []);

  // An explicit prop on one Tabs instance always wins over the global theme.
  const align = explicitAlign ?? rootAlign ?? DEFAULT_ALIGN;
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const [panelValues, setPanelValues] = React.useState<readonly string[]>([]);
  const baseId = React.useId();
  const value = controlledValue ?? uncontrolledValue;

  const setValue = React.useCallback(
    (next: string) => {
      if (controlledValue === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    [controlledValue, onValueChange],
  );

  const registerPanel = React.useCallback((panelValue: string) => {
    setPanelValues((current) => (current.includes(panelValue) ? current : [...current, panelValue]));
    return () => setPanelValues((current) => current.filter((entry) => entry !== panelValue));
  }, []);

  const context = React.useMemo<TabsContextValue>(
    () => ({ value, setValue, orientation, variant, align, baseId, panelValues, registerPanel }),
    [value, setValue, orientation, variant, align, baseId, panelValues, registerPanel],
  );

  return (
    <TabsContext.Provider value={context}>
      <div
        data-orientation={orientation}
        data-variant={variant}
        data-align={align}
        className={cn(
          "ui-tabs tabs min-w-0 max-w-full",
          variant === "primary" && "tabs--primary",
          variant === "secondary" && "tabs--secondary",
          className,
        )}
      >
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
  scrollPreviousLabel?: string;
  scrollNextLabel?: string;
}

export function TabsList({
  label,
  scrollPreviousLabel = "Scroll to previous tab",
  scrollNextLabel = "Scroll to next tab",
  className,
  children,
  ...props
}: TabsListProps) {
  const context = useTabsContext();
  const scrollerRef = React.useRef<HTMLDivElement | null>(null);
  const indicatorRef = React.useRef<HTMLSpanElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = React.useState(false);
  const [canScrollNext, setCanScrollNext] = React.useState(false);

  const updateIndicator = React.useCallback(() => {
    const scroller = scrollerRef.current;
    const indicator = indicatorRef.current;
    if (!scroller || !indicator) return;

    const selected = scroller.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!selected) {
      indicator.removeAttribute("data-ready");
      return;
    }

    const scrollerRect = scroller.getBoundingClientRect();
    const tabRect = selected.getBoundingClientRect();
    indicator.style.setProperty(
      "--tabs-indicator-x",
      `${tabRect.left - scrollerRect.left + scroller.scrollLeft}px`,
    );
    indicator.style.setProperty(
      "--tabs-indicator-y",
      `${tabRect.top - scrollerRect.top + scroller.scrollTop}px`,
    );
    indicator.style.setProperty("--tabs-indicator-width", `${tabRect.width}px`);
    indicator.style.setProperty("--tabs-indicator-height", `${tabRect.height}px`);
    indicator.setAttribute("data-ready", "true");
  }, []);

  // Keep the shared pill aligned through selection, label, sidebar and font
  // changes. The first frame is measured before paint so it never slides in
  // from the left edge on mount; animation is enabled one frame later.
  React.useLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator, context.value, context.orientation, children]);

  React.useEffect(() => {
    const indicator = indicatorRef.current;
    if (!indicator) return;
    const frame = window.requestAnimationFrame(() => {
      if (indicator.getAttribute("data-ready") === "true") {
        indicator.setAttribute("data-animate", "true");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  React.useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateIndicator());
    observer.observe(scroller);
    scroller
      .querySelectorAll<HTMLElement>('[role="tab"]')
      .forEach((tab) => observer.observe(tab));
    return () => observer.disconnect();
  }, [updateIndicator, context.value, children]);

  const updateOverflow = React.useCallback(() => {
    const element = scrollerRef.current;
    if (!element) return;
    if (context.orientation === "horizontal") {
      setCanScrollPrev(element.scrollLeft > 2);
      setCanScrollNext(element.scrollLeft + element.clientWidth < element.scrollWidth - 2);
    } else {
      setCanScrollPrev(element.scrollTop > 2);
      setCanScrollNext(element.scrollTop + element.clientHeight < element.scrollHeight - 2);
    }
  }, [context.orientation]);

  React.useLayoutEffect(() => {
    updateOverflow();
    const element = scrollerRef.current;
    if (!element) return;
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(updateOverflow);
    observer?.observe(element);
    element.addEventListener("scroll", updateOverflow, { passive: true });
    window.addEventListener("resize", updateOverflow);
    return () => {
      observer?.disconnect();
      element.removeEventListener("scroll", updateOverflow);
      window.removeEventListener("resize", updateOverflow);
    };
  }, [updateOverflow, children]);

  React.useEffect(() => {
    if (context.value) return;
    const first = scrollerRef.current?.querySelector<HTMLElement>(
      '[role="tab"]:not([aria-disabled="true"])',
    );
    const firstValue = first?.dataset.value;
    if (firstValue) context.setValue(firstValue);
  }, [context]);

  const scrollByPage = (direction: -1 | 1) => {
    const element = scrollerRef.current;
    if (!element) return;
    const amount = context.orientation === "horizontal"
      ? element.clientWidth * 0.8 * direction
      : element.clientHeight * 0.8 * direction;
    if (context.orientation === "horizontal") element.scrollBy({ left: amount, behavior: "smooth" });
    else element.scrollBy({ top: amount, behavior: "smooth" });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(
      scrollerRef.current?.querySelectorAll<HTMLElement>(
        '[role="tab"]:not([aria-disabled="true"])',
      ) ?? [],
    );
    if (tabs.length === 0) return;
    const activeIndex = tabs.indexOf(document.activeElement as HTMLElement);
    const nextKey = context.orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    const previousKey = context.orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";

    let nextIndex: number | undefined;
    if (event.key === nextKey) nextIndex = activeIndex + 1;
    else if (event.key === previousKey) nextIndex = activeIndex - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === undefined) return;

    event.preventDefault();
    const target = tabs[(nextIndex + tabs.length) % tabs.length];
    const targetValue = target?.dataset.value;
    if (!target || !targetValue) return;
    context.setValue(targetValue);
    target.focus();
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const PreviousIcon = context.orientation === "horizontal" ? ChevronLeft : ChevronUp;
  const NextIcon = context.orientation === "horizontal" ? ChevronRight : ChevronDown;

  return (
    <div className={cn("tabs__list-container min-w-0 max-w-full", className)} {...props}>
      {canScrollPrev ? (
        <button
          type="button"
          className="tabs__scroll-button"
          aria-label={scrollPreviousLabel}
          onClick={() => scrollByPage(-1)}
        >
          <PreviousIcon size={16} aria-hidden />
        </button>
      ) : null}
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={label}
        aria-orientation={context.orientation}
        className="tabs__scroller min-w-0 max-w-full"
        onKeyDown={onKeyDown}
      >
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className="tabs__indicator"
          data-testid="tabs-indicator"
        />
        {children}
      </div>
      {canScrollNext ? (
        <button
          type="button"
          className="tabs__scroll-button"
          aria-label={scrollNextLabel}
          onClick={() => scrollByPage(1)}
        >
          <NextIcon size={16} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
TabsList.displayName = "TabsList";

export interface TabsTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
  icon?: React.ReactNode;
}

export const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(
  ({ value, icon, className, children, disabled, onClick, ...props }, ref) => {
    const context = useTabsContext();
    const selected = context.value === value;

    return (
      <button
        ref={ref}
        type="button"
        role="tab"
        id={`${context.baseId}-tab-${value}`}
        data-value={value}
        data-selected={selected || undefined}
        aria-selected={selected}
        aria-controls={
          context.panelValues.includes(value)
            ? `${context.baseId}-panel-${value}`
            : undefined
        }
        aria-disabled={disabled || undefined}
        tabIndex={selected ? 0 : -1}
        className={cn("tabs__tab min-w-0", className)}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented || disabled) return;
          context.setValue(value);
        }}
        {...props}
      >
        {icon ? <span className="shrink-0" aria-hidden>{icon}</span> : null}
        {children}
      </button>
    );
  },
);
TabsTrigger.displayName = "TabsTrigger";

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
  forceMount?: boolean;
}

function MountedTabsPanel({ value, selected, className, children, ...props }: TabsContentProps & { selected: boolean }) {
  const context = useTabsContext();
  React.useEffect(() => context.registerPanel(value), [context.registerPanel, value]);

  return (
    <div
      role="tabpanel"
      id={`${context.baseId}-panel-${value}`}
      aria-labelledby={`${context.baseId}-tab-${value}`}
      data-state={selected ? "active" : "inactive"}
      hidden={!selected}
      tabIndex={0}
      className={cn("tabs__panel min-w-0 max-w-full", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function TabsContent({ value, forceMount = false, className, children, ...props }: TabsContentProps) {
  const context = useTabsContext();
  const selected = context.value === value;
  if (!selected && !forceMount) return null;

  return (
    <MountedTabsPanel
      value={value}
      selected={selected}
      className={className}
      {...props}
    >
      {children}
    </MountedTabsPanel>
  );
}
TabsContent.displayName = "TabsContent";
