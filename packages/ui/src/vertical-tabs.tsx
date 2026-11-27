"use client";

import * as React from "react";
import { cn } from "./cn";

/**
 * Dedicated vertical navigation component.
 *
 * This is intentionally separate from the horizontal `Tabs` capsule. It uses a
 * clean list of rows with one short structural indicator on the selected item;
 * there is no spine, dot rail or trailing chevron. Horizontal Tabs stay
 * untouched so the two controls can evolve independently.
 */
interface VerticalTabsContextValue {
  value: string;
  setValue: (value: string) => void;
  baseId: string;
  panelValues: readonly string[];
  registerPanel: (value: string) => () => void;
}

const VerticalTabsContext = React.createContext<VerticalTabsContextValue | null>(null);

function useVerticalTabsContext() {
  const context = React.useContext(VerticalTabsContext);
  if (!context) throw new Error("VerticalTabs components must be rendered inside <VerticalTabs>");
  return context;
}

export interface VerticalTabsProps {
  children: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
}

export function VerticalTabs({
  children,
  value: controlledValue,
  defaultValue = "",
  onValueChange,
  className,
}: VerticalTabsProps) {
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

  const context = React.useMemo<VerticalTabsContextValue>(
    () => ({ value, setValue, baseId, panelValues, registerPanel }),
    [value, setValue, baseId, panelValues, registerPanel],
  );

  return (
    <VerticalTabsContext.Provider value={context}>
      <div
        data-orientation="vertical"
        className={cn("ui-vertical-tabs vertical-tabs min-w-0", className)}
      >
        {children}
      </div>
    </VerticalTabsContext.Provider>
  );
}

export interface VerticalTabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
}

export const VerticalTabsList = React.forwardRef<HTMLDivElement, VerticalTabsListProps>(
  ({ label, className, children, onKeyDown, ...props }, ref) => {
    const context = useVerticalTabsContext();
    const innerRef = React.useRef<HTMLDivElement | null>(null);

    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        innerRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
      },
      [ref],
    );

    React.useEffect(() => {
      const selected = innerRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
      selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }, [context.value]);

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;
      const tabs = Array.from(
        innerRef.current?.querySelectorAll<HTMLElement>('[role="tab"]:not([aria-disabled="true"])') ?? [],
      );
      if (tabs.length === 0) return;
      const activeIndex = tabs.indexOf(document.activeElement as HTMLElement);
      let nextIndex: number | undefined;
      if (event.key === "ArrowDown") nextIndex = activeIndex + 1;
      else if (event.key === "ArrowUp") nextIndex = activeIndex - 1;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      if (nextIndex === undefined) return;
      event.preventDefault();
      const target = tabs[(nextIndex + tabs.length) % tabs.length];
      const targetValue = target?.dataset.value;
      if (!target || targetValue === undefined) return;
      context.setValue(targetValue);
      target.focus();
      target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    };

    return (
      <div ref={setRefs} className={cn("vertical-tabs__list", className)} {...props}>
        <div
          role="tablist"
          aria-label={label}
          aria-orientation="vertical"
          className="vertical-tabs__scroller"
          onKeyDown={handleKeyDown}
        >
          {children}
        </div>
      </div>
    );
  },
);
VerticalTabsList.displayName = "VerticalTabsList";

export interface VerticalTabsTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
  icon?: React.ReactNode;
}

export const VerticalTabsTrigger = React.forwardRef<HTMLButtonElement, VerticalTabsTriggerProps>(
  ({ value, icon, className, children, disabled, onClick, ...props }, ref) => {
    const context = useVerticalTabsContext();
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
          context.panelValues.includes(value) ? `${context.baseId}-panel-${value}` : undefined
        }
        aria-disabled={disabled || undefined}
        tabIndex={selected || context.value === "" ? 0 : -1}
        className={cn("vertical-tabs__tab min-w-0", className)}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented || disabled) return;
          context.setValue(value);
        }}
        {...props}
      >
        <span className="vertical-tabs__indicator" aria-hidden="true" />
        {icon ? <span className="vertical-tabs__icon shrink-0" aria-hidden>{icon}</span> : null}
        <span className="vertical-tabs__label min-w-0 flex-1 text-left">{children}</span>
      </button>
    );
  },
);
VerticalTabsTrigger.displayName = "VerticalTabsTrigger";

export interface VerticalTabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
  forceMount?: boolean;
}

export function VerticalTabsContent({
  value,
  forceMount = false,
  className,
  children,
  ...props
}: VerticalTabsContentProps) {
  const context = useVerticalTabsContext();
  const selected = context.value === value;

  React.useEffect(() => context.registerPanel(value), [context.registerPanel, value]);

  if (!selected && !forceMount) return null;

  return (
    <div
      role="tabpanel"
      id={`${context.baseId}-panel-${value}`}
      aria-labelledby={`${context.baseId}-tab-${value}`}
      data-state={selected ? "active" : "inactive"}
      hidden={!selected}
      className={cn("vertical-tabs__panel min-w-0", className)}
      {...props}
    >
      {children}
    </div>
  );
}
