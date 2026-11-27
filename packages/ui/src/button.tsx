import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { cn } from "./cn";

/**
 * Canonical button styles for web and desktop. Every action in the shared kit
 * resolves through this one definition so height, padding, icon spacing and
 * interaction states stay in sync. Theme-builder overrides remain token driven.
 */
export const buttonVariants = cva(
  "ui-button inline-flex shrink-0 items-center justify-center gap-[var(--button-icon-gap)] whitespace-nowrap rounded-[var(--button-primary-radius)] text-[length:var(--button-font-size)] font-semibold leading-none outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--button-primary-focus-ring)] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[pending=true]:pointer-events-none data-[pending=true]:opacity-[var(--button-loading-opacity,0.7)]",
  {
    variants: {
      variant: {
        primary:
          "border border-[var(--button-primary-border)] bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-[var(--button-primary-shadow)] hover:bg-[var(--button-primary-hover-bg)] hover:text-[var(--button-primary-hover-text)] active:bg-[var(--button-primary-active-bg)]",
        secondary:
          "border border-[var(--button-primary-border)] bg-[var(--button-secondary-bg)] text-[var(--button-secondary-text)] hover:bg-[var(--button-secondary-hover-bg)] active:bg-[var(--button-secondary-hover-bg)]",
        tertiary:
          "text-[var(--button-secondary-text)] hover:bg-[var(--button-secondary-hover-bg)] active:bg-[var(--button-secondary-hover-bg)]",
        outline:
          "border border-[var(--button-primary-border)] bg-[var(--button-outline-bg)] text-[var(--button-secondary-text)] hover:bg-[var(--button-secondary-hover-bg)] active:bg-[var(--button-secondary-hover-bg)]",
        ghost:
          "bg-[var(--button-ghost-bg)] text-[var(--button-secondary-text)] hover:bg-[var(--button-secondary-hover-bg)] active:bg-[var(--button-secondary-hover-bg)]",
        danger:
          "border border-[var(--button-danger-bg)] bg-[var(--button-danger-bg)] text-[var(--button-danger-text)] hover:bg-[var(--button-danger-hover-bg)] active:bg-[var(--button-danger-hover-bg)]",
        "danger-soft":
          "bg-[var(--toast-error-bg)] text-[var(--toast-error-text)] hover:bg-[var(--toast-error-bg)] active:bg-[var(--toast-error-bg)]",
        /** Backwards-compatible alias for `danger`. */
        destructive:
          "border border-[var(--button-danger-bg)] bg-[var(--button-danger-bg)] text-[var(--button-danger-text)] hover:bg-[var(--button-danger-hover-bg)] active:bg-[var(--button-danger-hover-bg)]",
        /** Shape aliases; sizing and behaviour are resolved by `Button`. */
        "icon-only":
          "border border-[var(--button-primary-border)] bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-[var(--button-primary-shadow)] hover:bg-[var(--button-primary-hover-bg)] active:bg-[var(--button-primary-active-bg)]",
        split:
          "border border-[var(--button-primary-border)] bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-[var(--button-primary-shadow)] hover:bg-[var(--button-primary-hover-bg)] active:bg-[var(--button-primary-active-bg)]",
        success:
          "border border-transparent bg-[var(--success)] text-[var(--primary-contrast)] hover:bg-[var(--success)] active:bg-[var(--success)]",
        warning:
          "border border-transparent bg-[var(--warning)] text-[var(--primary-contrast)] hover:bg-[var(--warning)] active:bg-[var(--warning)]",
        "success-soft":
          "bg-[var(--success-bg)] text-[var(--success)] hover:bg-[var(--success-bg)] active:bg-[var(--success-bg)]",
        "warning-soft":
          "bg-[var(--warning-bg)] text-[var(--warning)] hover:bg-[var(--warning-bg)] active:bg-[var(--warning-bg)]",
        /** Loading is a state alias for the primary action. */
        loading:
          "border border-[var(--button-primary-border)] bg-[var(--button-primary-bg)] text-[var(--button-primary-text)] shadow-[var(--button-primary-shadow)]",
      },
      size: {
        sm: "h-[calc(var(--button-height)-0.5rem)] px-[calc(var(--button-padding-x)-0.25rem)] text-xs",
        md: "h-[var(--button-height)] px-[var(--button-padding-x)]",
        lg: "h-[calc(var(--button-height)+0.25rem)] px-[calc(var(--button-padding-x)+0.25rem)]",
        icon: "size-[var(--button-height)] p-0",
        "icon-sm": "size-[calc(var(--button-height)-0.5rem)] p-0",
        "icon-lg": "size-[calc(var(--button-height)+0.25rem)] p-0",
      },
      fullWidth: {
        true: "w-full",
      },
      pending: {
        true: "",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    }
  }
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shows a spinner and blocks interaction while work is in flight. */
  isPending?: boolean;
  /** Alias for `isPending`. */
  loading?: boolean;
  /** Alias for `isPending`. */
  isLoading?: boolean;
  /** Square button for a single icon; keeps the label accessible. */
  isIconOnly?: boolean;
  /** Alias for `isIconOnly`. */
  iconOnly?: boolean;
  fullWidth?: boolean;
  /** Adds a separate dropdown/action segment beside the main action. */
  split?: boolean;
  /** Accessible name for the split segment. */
  splitLabel?: string;
  /** Required handler for the split segment; without it no segment is rendered. */
  onSplitClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      fullWidth,
      asChild = false,
      isPending = false,
      loading = false,
      isLoading = false,
      isIconOnly = false,
      iconOnly: iconOnlyProp = false,
      split = false,
      splitLabel,
      onSplitClick,
      disabled,
      children,
      "aria-label": ariaLabel,
      ...props
    },
    ref
  ) => {
    const pending = isPending || loading || isLoading || variant === "loading";
    const explicitIconVariant = variant === "icon-only";
    const showSplit = split || variant === "split";
    const resolvedVariant: ButtonVariant =
      pending || explicitIconVariant || variant === "split" ? "primary" : (variant ?? "primary");
    const iconOnly =
      isIconOnly ||
      iconOnlyProp ||
      explicitIconVariant ||
      size === "icon" ||
      size === "icon-sm" ||
      size === "icon-lg";
    const resolvedSize = iconOnly && !size ? "icon" : size;

    if (
      typeof process !== "undefined" &&
      process.env.NODE_ENV !== "production" &&
      iconOnly &&
      !ariaLabel &&
      !props["aria-labelledby"] &&
      !props.title
    ) {
      console.warn(
        "Button: icon-only buttons require an accessible name. Pass aria-label or aria-labelledby."
      );
    }

    const mainClassName = cn(
      buttonVariants({
        variant: resolvedVariant,
        size: resolvedSize,
        fullWidth,
        pending,
      }),
      showSplit && onSplitClick && "rounded-e-none border-e-0",
      className
    );

    const sharedProps = {
      "aria-busy": pending || undefined,
      "aria-disabled": disabled || pending || undefined,
      "aria-label": ariaLabel,
      "data-pending": pending || undefined,
      "data-loading": pending || undefined,
      "data-icon-only": iconOnly || undefined,
      "data-variant": variant ?? "primary",
      "data-size": size ?? (iconOnly ? "icon" : "md"),
    } as const;

    const mainButton = asChild && !showSplit ? (
      <Slot ref={ref} className={mainClassName} {...sharedProps} {...props}>
        {children}
      </Slot>
    ) : (
      <button
        ref={ref}
        className={mainClassName}
        disabled={disabled || pending}
        {...sharedProps}
        {...props}
      >
        {pending ? (
          <>
            <LoaderCircle size={16} className="animate-spin" aria-hidden />
            {iconOnly ? null : children}
          </>
        ) : (
          children
        )}
      </button>
    );

    if (showSplit && onSplitClick) {
      const splitClassName = cn(
        buttonVariants({ variant: resolvedVariant, size: resolvedSize }),
        "rounded-s-none border-s-0 px-0"
      );
      const fallbackSplitLabel =
        typeof children === "string" ? `${children} options` : "More options";

      return (
        <span
          role="group"
          data-split="true"
          className={cn("ui-button-split inline-flex max-w-full items-stretch", fullWidth && "w-full")}
        >
          {mainButton}
          <button
            type="button"
            className={splitClassName}
            aria-label={splitLabel ?? fallbackSplitLabel}
            disabled={disabled || pending}
            data-variant={variant ?? "primary"}
            data-size={size ?? (iconOnly ? "icon" : "md")}
            onClick={onSplitClick}
          >
            <ChevronDown size={14} aria-hidden />
          </button>
        </span>
      );
    }

    return mainButton;
  }
);
Button.displayName = "Button";

export interface ButtonGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: "horizontal" | "vertical";
}

/** Groups related actions with shared edges. */
export function ButtonGroup({
  orientation = "horizontal",
  className,
  children,
  ...props
}: ButtonGroupProps) {
  return (
    <div
      role="group"
      data-orientation={orientation}
      className={cn("ui-button-group", className)}
      {...props}
    >
      {children}
    </div>
  );
}
ButtonGroup.displayName = "ButtonGroup";
