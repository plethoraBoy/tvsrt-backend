import * as React from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "./cn";

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  name?: string;
  src?: string;
  size?: "sm" | "md" | "lg";
}

export function Avatar({ name = "", src, size = "md", className, ...props }: AvatarProps) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <span
      data-size={size}
      className={cn(
        "ui-avatar inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-light text-xs font-semibold text-primary",
        size === "sm" && "size-7 text-[10px]",
        size === "md" && "size-9",
        size === "lg" && "size-11 text-sm",
        className
      )}
      {...props}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        (initials || "?")
      )}
    </span>
  );
}

export const Kbd = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
  ({ className, ...props }, ref) => (
    <kbd ref={ref} className={cn("ui-kbd kbd", className)} {...props} />
  )
);
Kbd.displayName = "Kbd";

export const Separator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { orientation?: "horizontal" | "vertical" }
>(
  ({ className, orientation = "horizontal", ...props }, ref) => (
    <div
      ref={ref}
      role="separator"
      aria-orientation={orientation}
      data-orientation={orientation}
      className={cn(
        "ui-separator bg-line",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
        className
      )}
      {...props}
    />
  )
);
Separator.displayName = "Separator";

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value: number;
  max?: number;
  label?: string;
  tone?: "primary" | "success" | "warning" | "danger";
}

export function Progress({
  value,
  max = 100,
  label,
  tone = "primary",
  className,
  ...props
}: ProgressProps) {
  const percent = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const tones = {
    primary: "bg-primary",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
  };

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn("ui-progress h-1.5 w-full overflow-hidden rounded-full bg-secondary", className)}
      {...props}
    >
      <div
        className={cn("ui-progress__bar h-full rounded-full transition-[width]", tones[tone])}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export interface SpinnerProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: number;
  /** Explicit colour wins over the scoped `--spinner-color` token. */
  color?: string;
  label?: string;
}

export function Spinner({ size, color, label, className, style, ...props }: SpinnerProps) {
  const spinnerStyle = {
    ...(size !== undefined ? { "--ui-spinner-size": `${size}px` } : {}),
    ...(color ? { "--ui-spinner-color": color } : {}),
    ...style,
  } as React.CSSProperties;

  return (
    <span
      role={label ? "status" : undefined}
      className={cn("ui-spinner inline-flex shrink-0", className)}
      style={spinnerStyle}
      {...props}
    >
      {label ? <span className="sr-only">{label}</span> : null}
      <LoaderCircle className="ui-spinner__icon animate-spin" aria-hidden />
    </span>
  );
}
