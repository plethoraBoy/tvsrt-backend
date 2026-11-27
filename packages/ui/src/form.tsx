import * as React from "react";
import { cn } from "./cn";
import { controlInputClassName } from "./primitives";

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      data-slot="label"
      className={cn("ui-field__label block text-xs font-semibold text-foreground", className)}
      {...props}
    />
  )
);
Label.displayName = "Label";

export const Description = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("ui-field__description text-xs leading-relaxed text-muted", className)}
    {...props}
  />
));
Description.displayName = "Description";

export const ErrorMessage = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    role="alert"
    className={cn("ui-field__error text-xs font-medium text-danger", className)}
    {...props}
  />
));
ErrorMessage.displayName = "ErrorMessage";

export interface FieldProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
  description?: React.ReactNode;
  error?: string;
  htmlFor?: string;
  required?: boolean;
}

/** Label + control + help/error text composition. */
export function Field({
  label,
  description,
  error,
  htmlFor,
  required,
  className,
  children,
  ...props
}: FieldProps) {
  return (
    <div className={cn("ui-field flex min-w-0 flex-col gap-2", className)} {...props}>
      {label ? (
        <Label htmlFor={htmlFor}>
          {label}
          {required ? <span className="ml-0.5 text-danger" aria-hidden>*</span> : null}
        </Label>
      ) : null}
      {children}
      {error ? <ErrorMessage id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</ErrorMessage> : null}
      {!error && description ? <Description>{description}</Description> : null}
    </div>
  );
}

/** Backwards-friendly alias for TextField composition. */
export const TextField = Field;

export const TextArea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(({ className, invalid, ...props }, ref) => (
  <textarea
    ref={ref}
    data-invalid={invalid || undefined}
    aria-invalid={invalid || props["aria-invalid"] || undefined}
    className={cn(
      "ui-textarea min-h-[var(--textarea-min-height,6rem)] w-full resize-y rounded-[var(--textarea-radius,var(--input-radius,var(--radius-md)))] py-2",
      controlInputClassName,
      invalid && "border-danger bg-danger-bg text-danger focus:border-danger focus:ring-danger/10",
      className
    )}
    {...props}
  />
));
TextArea.displayName = "TextArea";

export interface InputGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  start?: React.ReactNode;
  end?: React.ReactNode;
  invalid?: boolean;
  /** Matches the height of the nested `Input` preset. */
  size?: "sm" | "md" | "lg";
}

const inputGroupSizeClasses: Record<NonNullable<InputGroupProps["size"]>, string> = {
  sm: "min-h-9",
  md: "min-h-[var(--input-height)]",
  lg: "min-h-11",
};

export function InputGroup({
  start,
  end,
  invalid,
  size = "md",
  className,
  children,
  ...props
}: InputGroupProps) {
  return (
    <div
      data-size={size}
      data-invalid={invalid || undefined}
      className={cn(
        "ui-input-group relative flex min-w-0 items-center rounded-[var(--input-radius,var(--radius-md))] border border-line bg-[var(--input-background,var(--card))] transition-colors focus-within:border-[var(--input-focus-border,var(--primary))] focus-within:ring-2 focus-within:ring-primary/10",
        inputGroupSizeClasses[size],
        invalid && "border-danger bg-danger-bg focus-within:border-danger focus-within:ring-danger/10",
        className
      )}
      {...props}
    >
      {start ? (
        <span className="ui-input-group__slot flex shrink-0 items-center gap-2 pl-[var(--input-padding,0.75rem)] text-muted">
          {start}
        </span>
      ) : null}
      <div className="min-w-0 flex-1 [&>input]:border-0 [&>input]:bg-transparent [&>input]:focus:ring-0">
        {children}
      </div>
      {end ? (
        <span className="ui-input-group__slot flex shrink-0 items-center gap-2 pr-2 text-muted">
          {end}
        </span>
      ) : null}
    </div>
  );
}

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  label?: string;
  description?: string;
  onCheckedChange?: (checked: boolean) => void;
}

export function Checkbox({
  label,
  description,
  onCheckedChange,
  className,
  checked,
  ...props
}: CheckboxProps) {
  const control = (
    <input
      type="checkbox"
      checked={checked}
      className={cn(
        "ui-checkbox size-[var(--checkbox-size,1rem)] shrink-0 cursor-pointer accent-[var(--checkbox-checked-bg,var(--primary))]",
        className
      )}
      onChange={(event) => onCheckedChange?.(event.target.checked)}
      {...props}
    />
  );

  if (!label && !description) return control;

  return (
    <label className="ui-checkbox-field flex cursor-pointer items-start gap-2 text-sm text-foreground">
      {control}
      <span className="flex flex-col">
        {label ? <span className="font-medium">{label}</span> : null}
        {description ? <span className="text-xs text-muted">{description}</span> : null}
      </span>
    </label>
  );
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  className,
}: SwitchProps) {
  return (
    <label
      className={cn(
        "ui-switch-field flex items-center gap-3 text-sm",
        disabled && "pointer-events-none opacity-50",
        className
      )}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-state={checked ? "checked" : "unchecked"}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "ui-switch relative inline-flex shrink-0 items-center rounded-full outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary/30",
          checked ? "bg-[var(--switch-active-track,var(--primary))]" : "bg-[var(--switch-track,var(--border))]"
        )}
      >
        <span className="ui-switch__thumb block rounded-full" aria-hidden />
      </button>
      {label || description ? (
        <span className="flex flex-col">
          {label ? <span className="font-medium text-foreground">{label}</span> : null}
          {description ? <span className="text-xs text-muted">{description}</span> : null}
        </span>
      ) : null}
    </label>
  );
}

export interface RadioGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  name: string;
  value?: string;
  onValueChange?: (value: string) => void;
}

export function RadioGroup({
  name,
  value,
  onValueChange,
  className,
  children,
  ...props
}: RadioGroupProps) {
  return (
    <div
      role="radiogroup"
      className={cn("ui-radio-group flex flex-col gap-2", className)}
      {...props}
    >
      {React.Children.map(children, (child) =>
        React.isValidElement<RadioProps>(child)
          ? React.cloneElement(child, {
              name,
              checked: value !== undefined ? child.props.value === value : child.props.checked,
              onChange: () => onValueChange?.(child.props.value),
            })
          : child
      )}
    </div>
  );
}

export interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  value: string;
  onValueChange?: (value: string) => void;
}

export function Radio({ label, value, onChange, onValueChange, className, ...props }: RadioProps) {
  return (
    <label className="ui-radio flex cursor-pointer items-center gap-2 text-sm text-foreground">
      <input
        type="radio"
        value={value}
        className={cn(
          "ui-radio__input size-[var(--radio-size,var(--checkbox-size,1rem))] shrink-0 accent-[var(--radio-selected,var(--primary))]",
          className
        )}
        onChange={(event) => {
          onChange?.(event);
          if (event.target.checked) onValueChange?.(value);
        }}
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}
