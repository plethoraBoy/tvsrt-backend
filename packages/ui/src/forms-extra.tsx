"use client";

import * as React from "react";
import { Minus, Plus, Search as SearchIcon } from "lucide-react";
import { cn } from "./cn";
import { Button } from "./button";
import { Input } from "./primitives";
import {
  Checkbox,
  Description,
  ErrorMessage,
  InputGroup,
  Label,
  type CheckboxProps,
} from "./form";
import { Spinner } from "./data-display";
import { CloseButton } from "./buttons-extra";

/** Compatibility name for the shared error text primitive. */
export const FieldError = ErrorMessage;
export type FieldErrorProps = React.HTMLAttributes<HTMLParagraphElement>;

export interface FieldsetProps extends React.FieldsetHTMLAttributes<HTMLFieldSetElement> {
  legend?: React.ReactNode;
  description?: React.ReactNode;
}

/** Semantic fieldset/legend group with optional help text. */
export const Fieldset = React.forwardRef<HTMLFieldSetElement, FieldsetProps>(
  ({ legend, description, className, children, ...props }, ref) => (
    <fieldset
      ref={ref}
      className={cn(
        "ui-fieldset flex flex-col gap-3 rounded-[var(--radius-lg)] border border-line bg-card p-4",
        className
      )}
      {...props}
    >
      {legend ? (
        <legend className="ui-fieldset__legend px-1 text-sm font-semibold text-foreground">
          {legend}
        </legend>
      ) : null}
      {description ? <Description className="-mt-1">{description}</Description> : null}
      {children}
    </fieldset>
  )
);
Fieldset.displayName = "Fieldset";

export interface FormProps extends React.FormHTMLAttributes<HTMLFormElement> {
  /** Disables every control in the form without changing submit handling. */
  isDisabled?: boolean;
  /** Accepted for API compatibility; native/browser validation is left untouched. */
  validationBehavior?: "native" | "aria";
}

export const Form = React.forwardRef<HTMLFormElement, FormProps>(
  (
    { isDisabled = false, validationBehavior: _validationBehavior, className, children, ...props },
    ref
  ) => (
    <form
      ref={ref}
      data-disabled={isDisabled || undefined}
      aria-disabled={isDisabled || undefined}
      className={cn("ui-form flex flex-col gap-4", className)}
      {...props}
    >
      {isDisabled ? (
        <fieldset disabled className="contents">
          {children}
        </fieldset>
      ) : (
        children
      )}
    </form>
  )
);
Form.displayName = "Form";

export interface InputOTPProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "defaultValue"> {
  length?: number;
  /** Full code string; empty slots are omitted when joining. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  separator?: React.ReactNode;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  description?: string;
  error?: string;
  /** Emits a hidden input so the code participates in native form submission. */
  name?: string;
  id?: string;
  inputClassName?: string;
  "aria-label"?: string;
}

export const InputOTP = React.forwardRef<HTMLDivElement, InputOTPProps>(
  (
    {
      length = 6,
      value: controlledValue,
      defaultValue = "",
      onChange,
      separator,
      placeholder,
      invalid = false,
      disabled = false,
      autoFocus = false,
      label,
      description,
      error,
      name,
      id,
      className,
      inputClassName,
      "aria-label": ariaLabel,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState(defaultValue);
    const value = controlledValue ?? uncontrolled;
    const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
    const generatedId = React.useId();
    const groupId = id ?? `${generatedId}-otp`;
    const labelId = `${groupId}-label`;
    const errorId = `${groupId}-error`;
    const descriptionId = `${groupId}-description`;
    const isInvalid = Boolean(invalid || error);

    const chars = React.useMemo(() => {
      const source = Array.from(value);
      return Array.from({ length }, (_, index) => source[index] ?? "");
    }, [length, value]);

    const emit = React.useCallback(
      (nextChars: string[]) => {
        const next = nextChars.join("").slice(0, length);
        if (controlledValue === undefined) setUncontrolled(next);
        onChange?.(next);
      },
      [controlledValue, length, onChange]
    );

    const focusInput = React.useCallback(
      (index: number) => {
        const target = inputRefs.current[Math.max(0, Math.min(length - 1, index))];
        target?.focus();
        target?.select();
      },
      [length]
    );

    const setCharAt = (index: number, raw: string) => {
      const char = raw.replace(/\s/g, "").slice(-1);
      const next = [...chars];
      next[index] = char;
      emit(next);
      if (char && index < length - 1) focusInput(index + 1);
    };

    const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          focusInput(index - 1);
          break;
        case "ArrowRight":
          event.preventDefault();
          focusInput(index + 1);
          break;
        case "Home":
          event.preventDefault();
          focusInput(0);
          break;
        case "End":
          event.preventDefault();
          focusInput(length - 1);
          break;
        case "Backspace":
          event.preventDefault();
          if (chars[index]) {
            const next = [...chars];
            next[index] = "";
            emit(next);
          } else if (index > 0) {
            const next = [...chars];
            next[index - 1] = "";
            emit(next);
            focusInput(index - 1);
          }
          break;
        case "Delete": {
          event.preventDefault();
          const next = [...chars];
          next[index] = "";
          emit(next);
          break;
        }
        default:
          break;
      }
    };

    const handlePaste = (index: number, event: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = Array.from(event.clipboardData.getData("text").replace(/[\s-]/g, ""));
      if (pasted.length === 0) return;
      event.preventDefault();
      const insert = pasted.slice(0, Math.max(0, length - index));
      const next = [...chars];
      insert.forEach((char, offset) => {
        next[index + offset] = char;
      });
      emit(next);
      focusInput(index + insert.length - 1);
    };

    return (
      <div ref={ref} className={cn("ui-otp flex min-w-0 flex-col gap-2", className)} {...props}>
        {label ? (
          <Label id={labelId} className="ui-otp__label">
            {label}
          </Label>
        ) : null}
        <div
          id={groupId}
          role="group"
          aria-labelledby={label ? labelId : undefined}
          aria-label={label ? undefined : (ariaLabel ?? "One-time code")}
          aria-describedby={error ? errorId : description ? descriptionId : undefined}
          aria-invalid={isInvalid || undefined}
          aria-disabled={disabled || undefined}
          data-invalid={isInvalid || undefined}
          className="ui-otp__group flex flex-wrap items-center gap-2"
        >
          {chars.map((char, index) => (
            <React.Fragment key={index}>
              {index > 0 && separator ? (
                <span className="ui-otp__separator text-muted" aria-hidden>
                  {separator}
                </span>
              ) : null}
              <Input
                ref={(node) => {
                  inputRefs.current[index] = node;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                maxLength={1}
                value={char}
                placeholder={placeholder}
                disabled={disabled}
                invalid={isInvalid}
                fullWidth={false}
                autoFocus={autoFocus && index === 0}
                aria-label={label ? `${label} digit ${index + 1} of ${length}` : `Digit ${index + 1} of ${length}`}
                className={cn(
                  "ui-otp__input w-10 px-0 text-center text-base font-semibold tabular-nums",
                  inputClassName
                )}
                onChange={(event) => setCharAt(index, event.target.value)}
                onKeyDown={(event) => handleKeyDown(index, event)}
                onPaste={(event) => handlePaste(index, event)}
                onFocus={(event) => event.target.select()}
              />
            </React.Fragment>
          ))}
        </div>
        {name ? <input type="hidden" name={name} value={value} /> : null}
        {error ? (
          <FieldError id={errorId}>{error}</FieldError>
        ) : description ? (
          <Description id={descriptionId}>{description}</Description>
        ) : null}
      </div>
    );
  }
);
InputOTP.displayName = "InputOTP";

/** Decimal helpers keep stepping string-based so values never drift through floats. */
function decimalPlaces(input: string): number {
  const index = input.indexOf(".");
  return index === -1 ? 0 : input.length - index - 1;
}

function toScaled(input: string, scale: number): bigint {
  const negative = input.startsWith("-");
  const unsigned = negative ? input.slice(1) : input;
  const [integerPart = "0", fractionPart = ""] = unsigned.split(".");
  const padded = `${fractionPart}${"0".repeat(scale)}`.slice(0, scale);
  const scaled = BigInt(`${integerPart || "0"}${padded}`);
  return negative ? -scaled : scaled;
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < BigInt(0);
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const integerPart = digits.slice(0, digits.length - scale) || "0";
  const fractionPart =
    scale > 0 ? digits.slice(digits.length - scale).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${integerPart}${fractionPart ? `.${fractionPart}` : ""}`;
}

function compareDecimal(a: string, b: string): number {
  const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
  const left = toScaled(a, scale);
  const right = toScaled(b, scale);
  return left < right ? -1 : left > right ? 1 : 0;
}

function addDecimal(a: string, b: string): string {
  const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
  return fromScaled(toScaled(a, scale) + toScaled(b, scale), scale);
}

function subtractDecimal(a: string, b: string): string {
  const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
  return fromScaled(toScaled(a, scale) - toScaled(b, scale), scale);
}

export interface NumberFieldProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "size" | "type" | "defaultValue"
  > {
  /** Returned as a string so typed and stepped values stay decimal-exact. */
  value?: string | number;
  onChange?: (value: string) => void;
  min?: number;
  max?: number;
  step?: number | string;
  label?: string;
  description?: string;
  error?: string;
  size?: "sm" | "md" | "lg";
  invalid?: boolean;
  decrementLabel?: string;
  incrementLabel?: string;
  inputClassName?: string;
}

export const NumberField = React.forwardRef<HTMLInputElement, NumberFieldProps>(
  (
    {
      value: controlledValue,
      onChange,
      min,
      max,
      step = 1,
      label,
      description,
      error,
      size = "md",
      decrementLabel = "Decrease value",
      incrementLabel = "Increase value",
      inputClassName,
      disabled,
      invalid,
      className,
      id,
      name,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState("");
    const value = controlledValue === undefined ? uncontrolled : String(controlledValue);
    const generatedId = React.useId();
    const inputId = id ?? `${generatedId}-number`;
    const errorId = `${inputId}-error`;
    const descriptionId = `${inputId}-description`;
    const isInvalid = Boolean(invalid || error);
    const stepText = String(step);
    const buttonSize = size === "lg" ? "icon" : "icon-sm";

    const emit = (next: string) => {
      if (controlledValue === undefined) setUncontrolled(next);
      onChange?.(next);
    };

    const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      if (next !== "" && !/^-?\d*\.?\d*$/.test(next)) return;
      emit(next);
    };

    const stepBy = (direction: 1 | -1) => {
      const base = value === "" ? "0" : value;
      let next = direction === 1 ? addDecimal(base, stepText) : subtractDecimal(base, stepText);
      if (min !== undefined && compareDecimal(next, String(min)) < 0) next = String(min);
      if (max !== undefined && compareDecimal(next, String(max)) > 0) next = String(max);
      emit(next);
    };

    const atMin = min !== undefined && value !== "" && compareDecimal(value, String(min)) <= 0;
    const atMax = max !== undefined && value !== "" && compareDecimal(value, String(max)) >= 0;
    const isDisabled = Boolean(disabled);

    return (
      <div className={cn("ui-number-field flex min-w-0 flex-col gap-2", className)}>
        {label ? <Label htmlFor={inputId}>{label}</Label> : null}
        <InputGroup size={size} invalid={isInvalid} aria-disabled={isDisabled || undefined}>
          <Button
            type="button"
            variant="tertiary"
            size={buttonSize}
            isIconOnly
            aria-label={decrementLabel}
            disabled={isDisabled || atMin}
            onClick={() => stepBy(-1)}
          >
            <Minus size={14} aria-hidden />
          </Button>
          <Input
            ref={ref}
            id={inputId}
            name={name}
            type="text"
            inputMode="decimal"
            value={value}
            size={size}
            disabled={isDisabled}
            invalid={isInvalid}
            aria-invalid={isInvalid || undefined}
            aria-describedby={error ? errorId : description ? descriptionId : undefined}
            onChange={handleInputChange}
            className={cn("text-center tabular-nums", inputClassName)}
            {...props}
          />
          <Button
            type="button"
            variant="tertiary"
            size={buttonSize}
            isIconOnly
            aria-label={incrementLabel}
            disabled={isDisabled || atMax}
            onClick={() => stepBy(1)}
          >
            <Plus size={14} aria-hidden />
          </Button>
        </InputGroup>
        {error ? (
          <FieldError id={errorId}>{error}</FieldError>
        ) : description ? (
          <Description id={descriptionId}>{description}</Description>
        ) : null}
      </div>
    );
  }
);
NumberField.displayName = "NumberField";

export interface SearchFieldProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "type" | "size"
  > {
  value?: string;
  onChange?: (value: string) => void;
  onClear?: () => void;
  label?: string;
  /** Keeps the label available to assistive technology without rendering it. */
  hideLabel?: boolean;
  description?: string;
  error?: string;
  startContent?: React.ReactNode;
  endContent?: React.ReactNode;
  isLoading?: boolean;
  isDisabled?: boolean;
  clearLabel?: string;
  size?: "sm" | "md" | "lg";
  invalid?: boolean;
  inputClassName?: string;
}

/** Search input with a leading Search icon and a token-styled clear control. */
export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  (
    {
      value: controlledValue,
      onChange,
      onClear,
      label,
      hideLabel = false,
      placeholder,
      description,
      error,
      startContent,
      endContent,
      isLoading = false,
      isDisabled = false,
      clearLabel = "Clear search",
      size = "md",
      invalid,
      inputClassName,
      className,
      id,
      disabled,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState("");
    const value = controlledValue ?? uncontrolled;
    const generatedId = React.useId();
    const inputId = id ?? `${generatedId}-search`;
    const errorId = `${inputId}-error`;
    const descriptionId = `${inputId}-description`;
    const isInvalid = Boolean(invalid || error);
    const isOff = Boolean(disabled || isDisabled);
    const showClear = value.length > 0 && !isOff && !isLoading;

    const emit = (next: string) => {
      if (controlledValue === undefined) setUncontrolled(next);
      onChange?.(next);
    };

    const clear = () => {
      emit("");
      onClear?.();
    };

    return (
      <div className={cn("ui-search-field flex min-w-0 flex-col gap-2", className)}>
        {label ? (
          <Label htmlFor={inputId} className={hideLabel ? "sr-only" : undefined}>
            {label}
          </Label>
        ) : null}
        <InputGroup
          size={size}
          invalid={isInvalid}
          aria-disabled={isOff || undefined}
          start={startContent ?? <SearchIcon size={16} aria-hidden />}
          end={
            <>
              {isLoading ? <Spinner size={14} label="Loading results" /> : null}
              {showClear ? (
                <CloseButton
                  label={clearLabel}
                  variant="ghost"
                  size="sm"
                  onClick={clear}
                  className="-mx-1"
                />
              ) : null}
              {endContent}
            </>
          }
        >
          <Input
            ref={ref}
            id={inputId}
            type="text"
            role="searchbox"
            value={value}
            placeholder={placeholder}
            size={size}
            disabled={isOff}
            invalid={isInvalid}
            aria-invalid={isInvalid || undefined}
            aria-describedby={error ? errorId : description ? descriptionId : undefined}
            onChange={(event) => emit(event.target.value)}
            className={inputClassName}
            {...props}
          />
        </InputGroup>
        {error ? (
          <FieldError id={errorId}>{error}</FieldError>
        ) : description ? (
          <Description id={descriptionId}>{description}</Description>
        ) : null}
      </div>
    );
  }
);
SearchField.displayName = "SearchField";

export interface CheckboxGroupProps
  extends Omit<React.FieldsetHTMLAttributes<HTMLFieldSetElement>, "onChange" | "defaultValue"> {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
  label?: string;
  description?: string;
  error?: string;
  isDisabled?: boolean;
  orientation?: "horizontal" | "vertical";
}

export const CheckboxGroup = React.forwardRef<HTMLFieldSetElement, CheckboxGroupProps>(
  (
    {
      value,
      defaultValue = [],
      onValueChange,
      label,
      description,
      error,
      isDisabled = false,
      orientation = "vertical",
      className,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState<string[]>(() => defaultValue);
    const current = value ?? uncontrolled;
    const generatedId = React.useId();
    const descriptionId = `${generatedId}-description`;
    const errorId = `${generatedId}-error`;

    const setChecked = (childValue: string, checked: boolean) => {
      const next = checked
        ? Array.from(new Set([...current, childValue]))
        : current.filter((item) => item !== childValue);
      if (value === undefined) setUncontrolled(next);
      onValueChange?.(next);
    };

    return (
      <fieldset
        ref={ref}
        disabled={isDisabled || undefined}
        aria-describedby={error ? errorId : description ? descriptionId : undefined}
        aria-invalid={Boolean(error) || undefined}
        data-disabled={isDisabled || undefined}
        className={cn("ui-checkbox-group flex flex-col gap-2", className)}
        {...props}
      >
        {label ? (
          <legend className="ui-checkbox-group__legend px-1 text-xs font-semibold text-foreground">
            {label}
          </legend>
        ) : null}
        <div
          className={cn(
            "ui-checkbox-group__items flex gap-4",
            orientation === "vertical" ? "flex-col" : "flex-row flex-wrap"
          )}
        >
          {React.Children.map(children, (child) => {
            if (!React.isValidElement<CheckboxProps>(child)) return child;
            const childValue = child.props.value;
            if (typeof childValue !== "string") return child;
            return React.cloneElement(child, {
              value: childValue,
              checked: current.includes(childValue),
              onCheckedChange: (checked: boolean) => {
                child.props.onCheckedChange?.(checked);
                setChecked(childValue, checked);
              },
            });
          })}
        </div>
        {error ? (
          <FieldError id={errorId}>{error}</FieldError>
        ) : description ? (
          <Description id={descriptionId}>{description}</Description>
        ) : null}
      </fieldset>
    );
  }
);
CheckboxGroup.displayName = "CheckboxGroup";
