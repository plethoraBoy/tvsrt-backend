import * as React from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { cn } from "./cn";

/**
 * Shared geometry for native controls (input, select, textarea, search and
 * table filters). Height is applied by each control so small/medium/large
 * presets stay consistent across the kit.
 */
export const controlInputClassName =
  "rounded-[var(--input-radius,var(--radius-md))] border border-line bg-[var(--input-background,var(--card))] px-[var(--input-padding,0.75rem)] text-[length:var(--input-font-size,0.875rem)] text-[var(--input-text,var(--foreground))] outline-none transition-colors placeholder:text-[var(--input-placeholder,var(--muted))] hover:border-primary/40 focus:border-[var(--input-focus-border,var(--primary))] focus:ring-2 focus:ring-primary/10 disabled:pointer-events-none disabled:opacity-50 disabled:bg-[var(--input-disabled-background,var(--secondary-surface))] read-only:bg-secondary";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";
export type BadgeVariant = "soft" | "solid" | "outline" | "dot";
export type BadgeSize = "sm" | "md";

const badgeTones: Record<BadgeTone, { soft: string; solid: string; outline: string; dot: string }> = {
  neutral: {
    // Neutral styling comes from --badge-* so it stays independent of other
    // tones; solid keeps its high-contrast treatment.
    soft: "",
    solid: "bg-foreground text-background",
    outline: "border",
    dot: "",
  },
  success: {
    soft: "bg-success-bg text-success",
    solid: "bg-success text-white",
    outline: "border border-success/40 text-success",
    dot: "text-success",
  },
  warning: {
    soft: "bg-warning-bg text-warning",
    solid: "bg-warning text-white",
    outline: "border border-warning/40 text-warning",
    dot: "text-warning",
  },
  danger: {
    soft: "bg-danger-bg text-danger",
    solid: "bg-danger text-white",
    outline: "border border-danger/40 text-danger",
    dot: "text-danger",
  },
  info: {
    soft: "bg-info-bg text-info",
    solid: "bg-info text-white",
    outline: "border border-info/40 text-info",
    dot: "text-info",
  },
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  variant?: BadgeVariant;
  size?: BadgeSize;
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, tone = "neutral", variant = "soft", size = "md", children, ...props }, ref) => (
    <span
      ref={ref}
      data-variant={variant}
      data-tone={tone}
      data-slot="badge"
      className={cn(
        "ui-badge inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--badge-radius,999px)] font-semibold",
        size === "sm"
          ? "min-h-5 px-[var(--badge-padding-x,0.5rem)] py-[var(--badge-padding-y,0.125rem)] text-[10px]"
          : "min-h-6 px-[var(--badge-padding-x,0.5rem)] py-[var(--badge-padding-y,0.125rem)] text-[length:var(--badge-font-size,0.75rem)]",
        badgeTones[tone][variant],
        className
      )}
      {...props}
    >
      {variant === "dot" ? (
        <span className="ui-badge__dot size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
      ) : null}
      {children}
    </span>
  )
);
Badge.displayName = "Badge";

export type InputSize = "sm" | "md" | "lg";

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  /** Lower emphasis for inputs placed inside a surface or card. */
  variant?: "primary" | "secondary";
  invalid?: boolean;
  /** Marks a validated field; consumes `--input-success-border`. */
  valid?: boolean;
  fullWidth?: boolean;
  /**
   * Height preset shared with buttons, selects and search fields. A number is
   * still accepted for callers spreading native input props (`size={number}`);
   * it is forwarded to the input and keeps the medium height preset.
   */
  size?: InputSize | number;
}

const inputSizeClasses: Record<InputSize, string> = {
  sm: "h-9 text-xs",
  md: "h-[var(--input-height)]",
  lg: "h-11 text-base",
};

function isPresetSize(size: InputProps["size"]): size is InputSize {
  return size === "sm" || size === "md" || size === "lg";
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      variant = "primary",
      invalid = false,
      valid = false,
      fullWidth = true,
      size = "md",
      ...props
    },
    ref
  ) => {
    const ariaInvalid = props["aria-invalid"];
    const showValid =
      valid &&
      !invalid &&
      (ariaInvalid === undefined || ariaInvalid === false || ariaInvalid === "false");
    const preset = isPresetSize(size) ? size : "md";
    const nativeSize = typeof size === "number" ? size : undefined;
    return (
      <input
        ref={ref}
        size={nativeSize}
        data-variant={variant}
        data-size={preset}
        data-invalid={invalid || undefined}
        data-valid={showValid || undefined}
        aria-invalid={invalid || props["aria-invalid"] || undefined}
        className={cn(
          "ui-input",
          controlInputClassName,
          inputSizeClasses[preset],
          variant === "secondary" && "bg-secondary",
          invalid && "border-danger bg-danger-bg text-danger focus:border-danger focus:ring-danger/10",
          showValid && "border-[var(--input-success-border)] focus:border-[var(--input-success-border)]",
          fullWidth && "w-full",
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export interface EmptyStateProps {
  title?: string;
  /** Backwards-compatible alias for `title`. */
  label?: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ title, label, description, action, className }: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        "ui-empty-state flex flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-line p-4 text-center sm:p-10",
        className
      )}
    >
      <span className="ui-empty-state__icon grid size-10 place-items-center rounded-full bg-secondary text-muted">
        <Inbox size={18} aria-hidden />
      </span>
      <p className="font-medium">{title ?? label}</p>
      {description ? <p className="max-w-sm text-sm text-muted">{description}</p> : null}
      {action}
    </div>
  );
}

export interface ErrorStateProps extends EmptyStateProps {}

export function ErrorState({ title, label, description, action, className }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "ui-error-state flex flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-danger/30 bg-danger-bg p-4 text-center sm:p-10",
        className
      )}
    >
      <span className="ui-error-state__icon grid size-10 place-items-center rounded-full bg-card text-danger">
        <AlertCircle size={18} aria-hidden />
      </span>
      <p className="font-medium text-danger">{title ?? label}</p>
      {description ? <p className="max-w-sm text-sm text-muted">{description}</p> : null}
      {action}
    </div>
  );
}
