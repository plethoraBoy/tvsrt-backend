"use client";

import * as React from "react";
import { LoaderCircle, Minus, Plus } from "lucide-react";
import { cn } from "./cn";

export interface QuantityStepperProps {
  value: number;
  onChange: (next: number) => void;
  /** Minimum selectable value. Defaults to 1. */
  min?: number;
  /** Maximum selectable value. No upper bound when omitted. */
  max?: number;
  step?: number;
  /** Accessible name for the whole group. */
  label?: string;
  decreaseLabel?: string;
  increaseLabel?: string;
  /** Accessible name for the optional numeric input. */
  inputLabel?: string;
  disabled?: boolean;
  /** Blocks edits and exposes `aria-busy` while a save is in flight. */
  loading?: boolean;
  /** Shows the invalid treatment; pair with `error` for an announcement. */
  invalid?: boolean;
  error?: string;
  /** Replaces the read-only value with a real numeric input. */
  editable?: boolean;
  /** Legacy alias used by the POS cart; both sizes exceed 44px. */
  largeControls?: boolean;
  className?: string;
}

const clamp = (value: number, min: number, max?: number) => {
  if (Number.isNaN(value)) return min;
  const bounded = Math.max(min, value);
  return max === undefined ? bounded : Math.min(max, bounded);
};

/**
 * Single shared quantity control for web, desktop and native clients.
 * Every control is at least 44px, the group is labelled, and the value is a
 * live region. It reuses the existing button/input tokens rather than adding
 * a parallel design system.
 */
export const QuantityStepper = React.forwardRef<HTMLDivElement, QuantityStepperProps>(
  (
    {
      value,
      onChange,
      min = 1,
      max,
      step = 1,
      label = "Quantity",
      decreaseLabel = "Decrease quantity",
      increaseLabel = "Increase quantity",
      inputLabel,
      disabled = false,
      loading = false,
      invalid = false,
      error,
      editable = false,
      largeControls = false,
      className,
    },
    ref
  ) => {
    const errorId = React.useId();
    const blocked = disabled || loading;
    const atMin = value <= min;
    const atMax = max !== undefined && value >= max;
    const showError = invalid || Boolean(error);

    const controlClass = cn(
      "ui-stepper__control grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-[var(--radius-md)] border border-line bg-surface text-foreground outline-none transition-colors duration-150",
      "hover:border-primary/40 hover:bg-accent hover:text-primary active:bg-primary/15",
      "focus-visible:ring-2 focus-visible:ring-[var(--focus,var(--primary))] focus-visible:ring-offset-2",
      "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
      largeControls && "size-12 min-h-12 min-w-12",
    );

    const commit = (next: number) => {
      if (blocked) return;
      onChange(clamp(next, min, max));
    };

    return (
      <div className={cn("inline-flex min-w-0 flex-col gap-1", className)}>
        <div
          ref={ref}
          role="group"
          aria-label={label}
          aria-busy={loading || undefined}
          aria-invalid={showError || undefined}
          aria-describedby={error ? errorId : undefined}
          data-invalid={showError ? "true" : undefined}
          data-loading={loading ? "true" : undefined}
          className={cn(
            "ui-stepper inline-flex min-h-11 items-center gap-1 rounded-[var(--radius-lg)] border bg-surface p-1",
            showError ? "border-danger" : "border-line",
            disabled && "opacity-60",
          )}
        >
          <button
            type="button"
            className={controlClass}
            disabled={blocked || atMin}
            aria-label={decreaseLabel}
            onClick={() => commit(value - step)}
          >
            <Minus size={18} aria-hidden />
          </button>

          {editable ? (
            <input
              type="number"
              inputMode="numeric"
              className="ui-stepper__input min-h-11 w-14 min-w-0 rounded-[var(--radius-md)] border border-transparent bg-transparent text-center text-sm font-semibold tabular-nums text-foreground outline-none transition-colors hover:border-line focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-[var(--focus,var(--primary))] disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={inputLabel ?? label}
              aria-invalid={showError || undefined}
              aria-describedby={error ? errorId : undefined}
              min={min}
              max={max}
              step={step}
              value={Number.isFinite(value) ? value : ""}
              disabled={blocked}
              onChange={(event) => {
                const next = event.target.valueAsNumber;
                if (!Number.isNaN(next)) commit(next);
              }}
              onBlur={(event) => {
                const next = event.currentTarget.valueAsNumber;
                if (!Number.isNaN(next)) commit(next);
              }}
            />
          ) : (
            <output
              className="min-w-8 px-1 text-center text-sm font-semibold tabular-nums text-foreground"
              aria-live="polite"
              aria-atomic="true"
            >
              {loading ? <LoaderCircle size={16} className="mx-auto animate-spin" aria-hidden /> : value}
            </output>
          )}
          {editable ? (
            <span className="sr-only" aria-live="polite" aria-atomic="true">{value}</span>
          ) : null}

          <button
            type="button"
            className={controlClass}
            disabled={blocked || atMax}
            aria-label={increaseLabel}
            onClick={() => commit(value + step)}
          >
            <Plus size={18} aria-hidden />
          </button>
        </div>
        {error ? (
          <p id={errorId} role="alert" className="text-micro text-danger">
            {error}
          </p>
        ) : null}
      </div>
    );
  }
);
QuantityStepper.displayName = "QuantityStepper";
