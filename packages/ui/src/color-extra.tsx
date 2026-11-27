"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "./cn";
import { Field } from "./form";
import { Input } from "./primitives";

export type ColorSwatchSize = "sm" | "md" | "lg";

export interface ColorSwatchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onSelect"> {
  /** Any CSS color accepted by `background-color` (hex, rgb, token, ...). */
  value: string;
  label?: string;
  selected?: boolean;
  onSelect?: (value: string) => void;
  size?: ColorSwatchSize;
}

const swatchSizes: Record<ColorSwatchSize, string> = {
  sm: "size-6",
  md: "size-8",
  lg: "size-10",
};

/** A single selectable color tile with toggle-button semantics. */
export const ColorSwatch = React.forwardRef<HTMLButtonElement, ColorSwatchProps>(
  (
    {
      value,
      label,
      selected = false,
      onSelect,
      size = "md",
      className,
      disabled,
      type = "button",
      ...props
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-label={label ?? value}
      aria-pressed={selected}
      title={label ?? value}
      data-selected={selected || undefined}
      className={cn(
        "ui-color-swatch relative inline-grid shrink-0 place-items-center rounded-[var(--radius-md)] outline-none transition-shadow",
        "hover:ring-2 hover:ring-primary/30 focus-visible:ring-2 focus-visible:ring-primary/20",
        "active:ring-2 active:ring-primary-hover disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:ring-0",
        selected && "ring-2 ring-primary ring-offset-2 ring-offset-card",
        swatchSizes[size],
        className
      )}
      onClick={() => onSelect?.(value)}
      {...props}
    >
      <span
        aria-hidden
        className="size-full rounded-[var(--radius-md)] border border-line"
        style={{ backgroundColor: value }}
      />
      {selected ? (
        <span
          aria-hidden
          className="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full border border-line bg-card text-primary shadow-sm"
        >
          <Check size={10} strokeWidth={3} />
        </span>
      ) : null}
    </button>
  )
);
ColorSwatch.displayName = "ColorSwatch";

/** A preset may be a raw CSS color or an object with an accessible label. */
export type ColorOption = string | { value: string; label?: string };

function normalizeColor(option: ColorOption): { value: string; label?: string } {
  return typeof option === "string" ? { value: option } : option;
}

export interface ColorSwatchPickerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  colors: ColorOption[];
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
  size?: ColorSwatchSize;
}

/** Horizontal group of preset color tiles. */
export function ColorSwatchPicker({
  colors,
  value,
  onChange,
  label = "Color presets",
  size = "md",
  className,
  ...props
}: ColorSwatchPickerProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("ui-color-swatch-picker flex flex-wrap items-center gap-2", className)}
      {...props}
    >
      {colors.map((option) => {
        const color = normalizeColor(option);
        return (
          <ColorSwatch
            key={color.value}
            value={color.value}
            label={color.label}
            size={size}
            selected={color.value === value}
            onSelect={onChange}
          />
        );
      })}
    </div>
  );
}

export interface ColorFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string;
  onChange?: (value: string) => void;
  label?: string;
  description?: string;
  error?: string;
}

/** Native color input presented with token-based chrome and a hex readout. */
export const ColorField = React.forwardRef<HTMLInputElement, ColorFieldProps>(
  (
    { value, onChange, label, description, error, className, id, disabled, ...props },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const describedBy = [
      description && !error ? `${inputId}-description` : null,
      error ? `${inputId}-error` : null,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <Field label={label} error={error} htmlFor={inputId} className={className}>
        <div className="flex items-center gap-3">
          <Input
            ref={ref}
            id={inputId}
            type="color"
            value={value}
            disabled={disabled}
            fullWidth={false}
            invalid={Boolean(error)}
            aria-describedby={describedBy || undefined}
            className={cn(
              "ui-color-field h-10 w-12 shrink-0 cursor-pointer p-1 disabled:cursor-not-allowed",
              "[&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[var(--radius-sm)] [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-line",
              "[&::-moz-color-swatch]:rounded-[var(--radius-sm)] [&::-moz-color-swatch]:border [&::-moz-color-swatch]:border-line"
            )}
            onChange={(event) => onChange?.(event.target.value)}
            {...props}
          />
          <span className="font-mono text-xs uppercase tabular-nums text-muted">{value}</span>
        </div>
        {description && !error ? (
          <p id={`${inputId}-description`} className="field-help">
            {description}
          </p>
        ) : null}
      </Field>
    );
  }
);
ColorField.displayName = "ColorField";

export interface ColorPickerProps extends Omit<ColorFieldProps, "onChange"> {
  colors?: ColorOption[];
  value: string;
  onChange?: (value: string) => void;
  /** Accessible label for the preset group. */
  swatchLabel?: string;
  swatchSize?: ColorSwatchSize;
}

/** ColorField plus optional preset swatches, sharing one value. */
export const ColorPicker = React.forwardRef<HTMLInputElement, ColorPickerProps>(
  ({ colors = [], value, onChange, swatchLabel, swatchSize, className, ...props }, ref) => (
    <div className={cn("ui-color-picker flex flex-col gap-3", className)}>
      <ColorField {...props} ref={ref} value={value} onChange={onChange} />
      {colors.length > 0 ? (
        <ColorSwatchPicker
          colors={colors}
          value={value}
          onChange={onChange}
          label={swatchLabel ?? "Color presets"}
          size={swatchSize}
        />
      ) : null}
    </div>
  )
);
ColorPicker.displayName = "ColorPicker";

export interface ColorSliderProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "min" | "max" | "step"
  > {
  value: number;
  onChange?: (value: number) => void;
  label?: string;
  /** Channel name shown beside the value, e.g. `Hue` or `Red`. */
  channel?: string;
  min?: number;
  max?: number;
  step?: number;
  description?: string;
  error?: string;
  formatValue?: (value: number) => string;
}

/** Single-channel range control; token-based track and thumb without gradients. */
export const ColorSlider = React.forwardRef<HTMLInputElement, ColorSliderProps>(
  (
    {
      value,
      onChange,
      label,
      channel,
      min = 0,
      max = 255,
      step = 1,
      description,
      error,
      formatValue,
      className,
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const describedBy = [
      description && !error ? `${inputId}-description` : null,
      error ? `${inputId}-error` : null,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <Field label={label} error={error} htmlFor={inputId} className={className}>
        <div className="flex items-center gap-3">
          <input
            ref={ref}
            id={inputId}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            disabled={disabled}
            aria-label={label ?? channel ?? "Color channel"}
            aria-describedby={describedBy || undefined}
            aria-invalid={Boolean(error) || undefined}
            className={cn(
              "ui-color-slider h-2 w-full cursor-pointer appearance-none rounded-full bg-secondary outline-none transition-colors",
              "hover:bg-border focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
              "[&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-card [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:transition-colors",
              "hover:[&::-webkit-slider-thumb]:bg-primary-hover active:[&::-webkit-slider-thumb]:bg-primary-hover",
              "[&::-moz-range-track]:h-2 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-secondary",
              "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-card [&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:transition-colors",
              "hover:[&::-moz-range-thumb]:bg-primary-hover active:[&::-moz-range-thumb]:bg-primary-hover"
            )}
            onChange={(event) => onChange?.(Number(event.target.value))}
            {...props}
          />
          <output
            htmlFor={inputId}
            className="w-12 shrink-0 text-right text-xs tabular-nums text-muted"
          >
            {formatValue ? formatValue(value) : value}
          </output>
        </div>
        {description && !error ? (
          <p id={`${inputId}-description`} className="field-help">
            {description}
          </p>
        ) : null}
      </Field>
    );
  }
);
ColorSlider.displayName = "ColorSlider";

export interface ColorAreaProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  colors: ColorOption[];
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
  columns?: number;
  size?: ColorSwatchSize;
}

/**
 * Discrete swatch-grid fallback for `ColorArea`. A continuous 2D
 * area requires a CSS gradient, which is intentionally excluded from this
 * design kit; this grid uses only solid token-colored tiles.
 */
export function ColorArea({
  colors,
  value,
  onChange,
  label = "Color grid",
  columns = 5,
  size = "md",
  className,
  style,
  ...props
}: ColorAreaProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "ui-color-area grid gap-2 rounded-[var(--radius-lg)] border border-line bg-surface p-3",
        className
      )}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, ...style }}
      {...props}
    >
      {colors.map((option) => {
        const color = normalizeColor(option);
        return (
          <div key={color.value} className="flex justify-center">
            <ColorSwatch
              value={color.value}
              label={color.label}
              size={size}
              selected={color.value === value}
              onSelect={onChange}
            />
          </div>
        );
      })}
    </div>
  );
}
