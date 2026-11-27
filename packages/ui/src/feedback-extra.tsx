import * as React from "react";
import { Progress, type ProgressProps } from "./data-display";
import { cn } from "./cn";

export type FeedbackTone = "primary" | "success" | "warning" | "danger";

const toneBars: Record<FeedbackTone, string> = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

const toneText: Record<FeedbackTone, string> = {
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

function clampPercent(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max)) return 0;
  if (max <= min) return 0;
  return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
}

/* -------------------------------------------------------------------------- */
/* Meter                                                                      */
/* -------------------------------------------------------------------------- */

export interface MeterProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  value: number;
  min?: number;
  max?: number;
  label: string;
  tone?: FeedbackTone;
  /** Show the current value alongside the label. */
  showValue?: boolean;
}

/**
 * A measurement within a bounded range (`role="meter"`), distinct from the
 * task-completion semantics of `Progress`.
 */
export const Meter = React.forwardRef<HTMLDivElement, MeterProps>(
  (
    {
      value,
      min: minProp = 0,
      max: maxProp = 100,
      label,
      tone = "primary",
      showValue = false,
      className,
      ...props
    },
    ref
  ) => {
    const bounded = Math.max(minProp, Math.min(maxProp, value));
    const percent = clampPercent(bounded, minProp, maxProp);

    return (
      <div
        ref={ref}
        className={cn("ui-meter flex min-w-0 flex-col gap-2", className)}
        {...props}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-foreground">{label}</span>
          {showValue ? (
            <span className="tabular-nums text-muted">
              {bounded} / {maxProp}
            </span>
          ) : null}
        </div>
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={minProp}
          aria-valuemax={maxProp}
          aria-valuenow={bounded}
          aria-valuetext={`${Math.round(percent)}%`}
          data-tone={tone}
          className="ui-meter__track h-[var(--progress-height,0.5rem)] w-full overflow-hidden rounded-full bg-[var(--progress-track,var(--secondary))]"
        >
          <div
            className={cn(
              "ui-meter__fill h-full rounded-full transition-[width] duration-150",
              toneBars[tone]
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    );
  }
);
Meter.displayName = "Meter";

/* -------------------------------------------------------------------------- */
/* ProgressCircle                                                             */
/* -------------------------------------------------------------------------- */

export interface ProgressCircleProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  label: string;
  value?: number;
  max?: number;
  /** Removes `aria-valuenow` and shows a rotating arc. */
  isIndeterminate?: boolean;
  /** Diameter in pixels. */
  size?: number;
  /** Stroke width in pixels. */
  strokeWidth?: number;
  tone?: FeedbackTone;
  showValue?: boolean;
}

/**
 * Circular progress indicator drawn with a plain SVG stroke (no gradients).
 * Determinate values expose `aria-valuenow`; indeterminate values expose
 * `aria-busy` with no `aria-valuenow`.
 */
export const ProgressCircle = React.forwardRef<
  HTMLDivElement,
  ProgressCircleProps
>(
  (
    {
      label,
      value = 0,
      max = 100,
      isIndeterminate = false,
      size = 44,
      strokeWidth = 4,
      tone = "primary",
      showValue = false,
      className,
      ...props
    },
    ref
  ) => {
    const bounded = Math.max(0, Math.min(max, value));
    const percent = clampPercent(bounded, 0, max);
    const radius = Math.max(1, (size - strokeWidth) / 2);
    const circumference = 2 * Math.PI * radius;

    return (
      <div
        ref={ref}
        role="progressbar"
        aria-label={label}
        aria-valuemin={isIndeterminate ? undefined : 0}
        aria-valuemax={isIndeterminate ? undefined : max}
        aria-valuenow={isIndeterminate ? undefined : bounded}
        aria-valuetext={isIndeterminate ? undefined : `${Math.round(percent)}%`}
        aria-busy={isIndeterminate || undefined}
        data-tone={tone}
        className={cn(
          "ui-progress-circle relative inline-grid shrink-0 place-items-center",
          toneText[tone],
          className
        )}
        style={{ width: size, height: size }}
        {...props}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
          focusable="false"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--secondary)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            className={cn(
              isIndeterminate
                ? "origin-center animate-spin"
                : "transition-[stroke-dashoffset] duration-150"
            )}
            style={
              isIndeterminate
                ? {
                    strokeDasharray: `${circumference * 0.25} ${circumference}`,
                    transformOrigin: "center",
                    transformBox: "fill-box",
                  }
                : {
                    strokeDasharray: circumference,
                    strokeDashoffset: circumference * (1 - percent / 100),
                  }
            }
          />
        </svg>
        {showValue && !isIndeterminate ? (
          <span className="absolute text-xs font-semibold tabular-nums text-foreground">
            {Math.round(percent)}%
          </span>
        ) : null}
      </div>
    );
  }
);
ProgressCircle.displayName = "ProgressCircle";

/* -------------------------------------------------------------------------- */
/* ProgressBar                                                                */
/* -------------------------------------------------------------------------- */

export interface ProgressBarProps extends Omit<ProgressProps, "value"> {
  value?: number;
  /** Renders a busy bar with no `aria-valuenow`. */
  isIndeterminate?: boolean;
  /** Show the completion percentage next to the label. */
  showValue?: boolean;
}

/** Thin adapter over `Progress` that adds a visible label and indeterminate state. */
export const ProgressBar = React.forwardRef<HTMLDivElement, ProgressBarProps>(
  (
    {
      value = 0,
      max = 100,
      label,
      tone = "primary",
      isIndeterminate = false,
      showValue = false,
      className,
      ...props
    },
    ref
  ) => {
    const bounded = Math.max(0, Math.min(max, value));
    const percent = clampPercent(bounded, 0, max);
    const hasHeader = Boolean(label) || showValue;

    return (
      <div
        ref={ref}
        className={cn("ui-progress-bar flex min-w-0 flex-col gap-2", className)}
        {...props}
      >
        {hasHeader ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">{label}</span>
            {showValue && !isIndeterminate ? (
              <span className="tabular-nums text-muted">{Math.round(percent)}%</span>
            ) : null}
          </div>
        ) : null}
        {isIndeterminate ? (
          <div
            role="progressbar"
            aria-label={label}
            aria-busy="true"
            className="ui-progress h-[var(--progress-height,0.5rem)] w-full overflow-hidden rounded-full bg-[var(--progress-track,var(--secondary))]"
          >
            <div
              className={cn(
                "ui-progress__bar h-full w-2/5 animate-pulse rounded-full",
                toneBars[tone]
              )}
            />
          </div>
        ) : (
          <Progress value={bounded} max={max} label={label} tone={tone} />
        )}
      </div>
    );
  }
);
ProgressBar.displayName = "ProgressBar";
