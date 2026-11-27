"use client";

import * as React from "react";
import { Avatar, Separator } from "./data-display";
import { Badge } from "./primitives";
import { cn } from "./cn";

/* -------------------------------------------------------------------------- */
/* Surface                                                                    */
/* -------------------------------------------------------------------------- */

export type SurfaceVariant = "default" | "secondary" | "tertiary" | "transparent";

export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  /** Adds a subtle `border-line` outline. */
  withBorder?: boolean;
}

const surfaceVariants: Record<SurfaceVariant, string> = {
  default: "bg-card shadow-card",
  secondary: "bg-secondary",
  tertiary: "bg-background",
  transparent: "bg-transparent",
};

/** Plain container with the project's prominence levels and 4px-based radius. */
export const Surface = React.forwardRef<HTMLDivElement, SurfaceProps>(
  ({ variant = "default", withBorder = false, className, ...props }, ref) => (
    <div
      ref={ref}
      data-variant={variant}
      className={cn(
        "ui-surface rounded-[var(--radius-lg)] text-foreground",
        surfaceVariants[variant],
        withBorder && "border border-line",
        className
      )}
      {...props}
    />
  )
);
Surface.displayName = "Surface";

/* -------------------------------------------------------------------------- */
/* Toolbar                                                                    */
/* -------------------------------------------------------------------------- */

export type ToolbarOrientation = "horizontal" | "vertical";

const ToolbarOrientationContext = React.createContext<ToolbarOrientation>("horizontal");

export interface ToolbarProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "aria-label"> {
  /** Accessible name for the toolbar. */
  "aria-label": string;
  orientation?: ToolbarOrientation;
  /** Allow controls to wrap (horizontal only). Defaults to true. */
  wrap?: boolean;
}

/** `role="toolbar"` container with optional wrapping and separators. */
export const Toolbar = React.forwardRef<HTMLDivElement, ToolbarProps>(
  ({ orientation = "horizontal", wrap = true, className, children, ...props }, ref) => (
    <ToolbarOrientationContext.Provider value={orientation}>
      <div
        ref={ref}
        role="toolbar"
        aria-orientation={orientation}
        data-orientation={orientation}
        className={cn(
          "ui-toolbar flex gap-2",
          orientation === "horizontal" ? "items-center" : "flex-col items-stretch",
          wrap && orientation === "horizontal" && "flex-wrap",
          className
        )}
        {...props}
      >
        {children}
      </div>
    </ToolbarOrientationContext.Provider>
  )
);
Toolbar.displayName = "Toolbar";

/** Separator that automatically matches the surrounding Toolbar orientation. */
export const ToolbarSeparator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const orientation = React.useContext(ToolbarOrientationContext);
  const separatorOrientation =
    orientation === "horizontal" ? "vertical" : "horizontal";

  return (
    <Separator
      ref={ref}
      orientation={separatorOrientation}
      className={cn(
        separatorOrientation === "vertical" ? "h-6 w-px" : "h-px w-full",
        className
      )}
      {...props}
    />
  );
});
ToolbarSeparator.displayName = "ToolbarSeparator";

/* -------------------------------------------------------------------------- */
/* AvatarGroup                                                                */
/* -------------------------------------------------------------------------- */

export interface AvatarGroupItem {
  name: string;
  src?: string;
}

export interface AvatarGroupProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  items: AvatarGroupItem[];
  /** Maximum avatars to render before showing the overflow count. */
  max?: number;
  size?: "sm" | "md" | "lg";
  /** Accessible name for the group. */
  label?: string;
  /** Formats the overflow badge text. Defaults to `+N`. */
  formatOverflow?: (count: number) => string;
}

/** Overlapping avatar stack with a `+N` overflow badge. */
export const AvatarGroup = React.forwardRef<HTMLDivElement, AvatarGroupProps>(
  (
    {
      items,
      max = 4,
      size = "md",
      label,
      formatOverflow = (count) => `+${count}`,
      className,
      ...props
    },
    ref
  ) => {
    const visible = items.slice(0, Math.max(0, max));
    const overflow = Math.max(0, items.length - visible.length);

    return (
      <div
        ref={ref}
        role="group"
        aria-label={label ?? `${items.length} people`}
        className={cn("ui-avatar-group flex items-center", className)}
        {...props}
      >
        {visible.map((item, index) => (
          <Avatar
            key={`${item.name}-${index}`}
            name={item.name}
            src={item.src}
            size={size}
            title={item.name}
            className={cn("ring-2 ring-card", index > 0 && "-ml-2")}
          />
        ))}
        {overflow > 0 ? (
          <Badge
            tone="neutral"
            variant="soft"
            size="sm"
            aria-label={`${overflow} more`}
            className="-ml-2 rounded-full ring-2 ring-card"
          >
            {formatOverflow(overflow)}
          </Badge>
        ) : null}
      </div>
    );
  }
);
AvatarGroup.displayName = "AvatarGroup";
