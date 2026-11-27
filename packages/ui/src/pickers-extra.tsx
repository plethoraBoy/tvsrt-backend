"use client";

import * as React from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { Button } from "./button";
import { cn } from "./cn";
import { Field } from "./form";
import { Input } from "./primitives";

/** Data shape for a single choice rendered by {@link Select} or {@link ComboBox}. */
export interface SelectOption {
  id: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

/** Compatibility alias for the shared select item primitive. */
export type ComboBoxOption = SelectOption;

/**
 * Helper component for `<select>` children when `options` is not used.
 * `description` is exposed as the native option tooltip since `<option>`
 * cannot render secondary content.
 */
export interface SelectItem extends React.OptionHTMLAttributes<HTMLOptionElement> {
  description?: string;
}

export const SelectItem = React.forwardRef<HTMLOptionElement, SelectItem>(
  ({ description, children, ...props }, ref) => (
    <option ref={ref} title={description} {...props}>
      {children}
    </option>
  )
);
SelectItem.displayName = "SelectItem";

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value" | "defaultValue" | "onChange" | "children"> {
  options?: SelectOption[];
  /** Controlled selected option id. */
  value?: string;
  /** Uncontrolled initial option id. */
  defaultValue?: string;
  /** Receives the selected option id, or `""` when the placeholder is active. */
  onChange?: (value: string) => void;
  label?: string;
  placeholder?: string;
  description?: string;
  error?: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  children?: React.ReactNode;
}

function optionsFromChildren(children: React.ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === "option" || (child.type as { displayName?: string })?.displayName === "SelectItem") {
      const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement> & { children?: React.ReactNode; description?: string };
      const value = props.value != null ? String(props.value) : "";
      const label = typeof props.children === "string" || typeof props.children === "number"
        ? String(props.children)
        : String(value);
      out.push({ id: value, label, disabled: Boolean(props.disabled), description: props.description ?? (typeof props.title === "string" ? props.title : undefined) });
    }
  });
  return out;
}

/**
 * Custom dropdown select with responsive width, keyboard navigation, and accessible listbox.
 */
export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      options,
      value,
      defaultValue,
      onChange,
      label,
      placeholder,
      description,
      error,
      disabled = false,
      variant = "primary",
      className,
      id,
      required,
      children,
      name,
      "aria-describedby": ariaDescribedBy,
      "aria-invalid": ariaInvalid,
      "aria-label": ariaLabel,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const selectId = id ?? generatedId;
    const listId = `${selectId}-listbox`;
    const invalid = Boolean(error) || Boolean(ariaInvalid);
    const resolvedOptions = React.useMemo(
      () => (options && options.length > 0 ? options : optionsFromChildren(children)),
      [options, children]
    );
    const isControlled = value !== undefined;
    const [uncontrolled, setUncontrolled] = React.useState(defaultValue ?? "");
    const currentValue = isControlled ? (value ?? "") : uncontrolled;
    const [open, setOpen] = React.useState(false);
    const [activeIndex, setActiveIndex] = React.useState(-1);
    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const triggerRef = React.useRef<HTMLButtonElement | null>(null);
    const listRef = React.useRef<HTMLUListElement | null>(null);

    React.useImperativeHandle(ref, () => triggerRef.current as HTMLButtonElement);

    const selected = resolvedOptions.find((o) => o.id === currentValue);
    const display = selected?.label ?? (placeholder || "");
    const isPlaceholder = !selected && Boolean(placeholder);

    const describedBy = [
      description ? `${selectId}-description` : null,
      error ? `${selectId}-error` : null,
      ariaDescribedBy,
    ]
      .filter(Boolean)
      .join(" ");

    const commit = React.useCallback((next: string) => {
      if (!isControlled) setUncontrolled(next);
      onChange?.(next);
      setOpen(false);
      setActiveIndex(-1);
      triggerRef.current?.focus();
    }, [isControlled, onChange]);

    React.useEffect(() => {
      if (!open) return;
      const idx = resolvedOptions.findIndex((o) => o.id === currentValue && !o.disabled);
      setActiveIndex(idx >= 0 ? idx : resolvedOptions.findIndex((o) => !o.disabled));
    }, [open, resolvedOptions, currentValue]);

    React.useEffect(() => {
      if (!open) return;
      const onDoc = (event: MouseEvent) => {
        if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
      };
      document.addEventListener("mousedown", onDoc);
      return () => document.removeEventListener("mousedown", onDoc);
    }, [open]);

    React.useEffect(() => {
      if (!open || activeIndex < 0) return;
      listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
    }, [open, activeIndex]);

    const move = (dir: 1 | -1) => {
      if (resolvedOptions.length === 0) return;
      let next = activeIndex;
      for (let i = 0; i < resolvedOptions.length; i++) {
        next = (next + dir + resolvedOptions.length) % resolvedOptions.length;
        if (!resolvedOptions[next]?.disabled) break;
      }
      setActiveIndex(next);
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          if (!open) { setOpen(true); return; }
          move(1);
          break;
        case "ArrowUp":
          event.preventDefault();
          if (!open) { setOpen(true); return; }
          move(-1);
          break;
        case "Enter":
        case " ":
          event.preventDefault();
          if (!open) { setOpen(true); return; }
          if (activeIndex >= 0 && resolvedOptions[activeIndex] && !resolvedOptions[activeIndex].disabled) {
            commit(resolvedOptions[activeIndex].id);
          }
          break;
        case "Escape":
          if (open) { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
          break;
        case "Tab":
          setOpen(false);
          break;
        case "Home":
          if (open) { event.preventDefault(); setActiveIndex(resolvedOptions.findIndex((o) => !o.disabled)); }
          break;
        case "End":
          if (open) { event.preventDefault(); for (let i = resolvedOptions.length - 1; i >= 0; i--) { if (!resolvedOptions[i]?.disabled) { setActiveIndex(i); break; } } }
          break;
        default:
          break;
      }
    };

    return (
      <Field
        label={label}
        error={error}
        htmlFor={selectId}
        required={required}
        className={className}
      >
        <div ref={rootRef} className={cn("ui-select-root relative w-full min-w-0", className)}>
          {name ? <input type="hidden" name={name} value={currentValue} /> : null}
          <button
            ref={triggerRef}
            id={selectId}
            type="button"
            role="combobox"
            aria-controls={listId}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy || undefined}
            aria-label={ariaLabel}
            disabled={disabled}
            data-variant={variant}
            data-state={open ? "open" : "closed"}
            className={cn(
              "ui-select-trigger flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[var(--radius-md)] border border-line bg-card px-3 text-left text-sm text-foreground outline-none transition-colors",
              "hover:border-primary/40 focus:border-primary focus:ring-2 focus:ring-primary/10",
              "disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-50",
              variant === "secondary" && "bg-secondary",
              invalid && "border-danger bg-danger-bg text-danger focus:border-danger focus:ring-danger/10",
              open && "border-primary ring-2 ring-primary/10"
            )}
            onClick={() => !disabled && setOpen((v) => !v)}
            onKeyDown={onKeyDown}
            {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
          >
            <span className={cn("min-w-0 flex-1 truncate", isPlaceholder && "text-muted")}>{display}</span>
            <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-muted transition-transform", open && "rotate-180")} />
          </button>
          {open ? (
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={label ?? ariaLabel ?? "Options"}
              className="ui-select-listbox absolute z-[var(--z-dropdown,40)] mt-1 max-h-64 w-full min-w-[min(100%,12rem)] overflow-auto rounded-[var(--radius-lg)] border border-line bg-card p-1.5 shadow-lift"
            >
              {placeholder ? (
                <li
                  role="option"
                  aria-selected={currentValue === ""}
                  data-index={-2}
                  className={cn(
                    "flex cursor-pointer items-center rounded-[var(--radius-md)] px-2.5 py-2 text-sm text-muted outline-none hover:bg-surface",
                    currentValue === "" && "bg-surface"
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit("")}
                >
                  <span className="min-w-0 flex-1 truncate">{placeholder}</span>
                  {currentValue === "" ? <Check size={14} className="ml-2 shrink-0 text-primary" aria-hidden /> : null}
                </li>
              ) : null}
              {resolvedOptions.map((option, index) => {
                const selectedOption = option.id === currentValue;
                const active = index === activeIndex;
                return (
                  <li
                    key={option.id}
                    role="option"
                    aria-selected={selectedOption}
                    aria-disabled={option.disabled || undefined}
                    data-index={index}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-sm text-foreground outline-none transition-colors",
                      active && "bg-surface",
                      selectedOption && "font-medium text-primary",
                      option.disabled && "pointer-events-none opacity-40"
                    )}
                    onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => !option.disabled && commit(option.id)}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {selectedOption ? <Check size={14} className="shrink-0 text-primary" aria-hidden /> : null}
                  </li>
                );
              })}
              {resolvedOptions.length === 0 ? (
                <li className="px-2.5 py-2 text-sm text-muted" role="presentation">No options</li>
              ) : null}
            </ul>
          ) : null}
        </div>
        {description && !error ? (
          <p id={`${selectId}-description`} className="field-help">
            {description}
          </p>
        ) : null}
      </Field>
    );
  }
);
Select.displayName = "Select";

export interface ComboBoxProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "defaultValue"> {
  options: ComboBoxOption[];
  /** Controlled selected option id. */
  value?: string | null;
  onValueChange?: (value: string | null) => void;
  /** Controlled input text (what the user typed). */
  inputValue?: string;
  onInputChange?: (value: string) => void;
  label?: string;
  placeholder?: string;
  description?: string;
  error?: string;
  disabled?: boolean;
  emptyMessage?: string;
  variant?: "primary" | "secondary";
  name?: string;
  id?: string;
  required?: boolean;
  autoComplete?: string;
}

/**
 * Text input with a filterable, keyboard-navigable option list.
 * Uses `role="combobox"` with `aria-activedescendant` on the input and
 * `role="listbox"` on the popup.
 */
export const ComboBox = React.forwardRef<HTMLInputElement, ComboBoxProps>(
  (
    {
      options,
      value,
      onValueChange,
      inputValue,
      onInputChange,
      label,
      placeholder,
      description,
      error,
      disabled = false,
      emptyMessage = "No results found",
      variant = "primary",
      name,
      id,
      required,
      autoComplete = "off",
      className,
      onBlur,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const baseId = id ?? generatedId;
    const inputId = baseId;
    const listId = `${baseId}-listbox`;
    const [uncontrolledValue, setUncontrolledValue] = React.useState<string | null>(value ?? null);
    const [uncontrolledInput, setUncontrolledInput] = React.useState(inputValue ?? "");
    const [open, setOpen] = React.useState(false);
    const [activeIndex, setActiveIndex] = React.useState(-1);
    const rootRef = React.useRef<HTMLDivElement | null>(null);

    const selectedId = value !== undefined ? value : uncontrolledValue;
    const text = inputValue !== undefined ? inputValue : uncontrolledInput;
    const invalid = Boolean(error);

    // Keep an uncontrolled text field in sync when a controlled value arrives.
    React.useEffect(() => {
      if (inputValue !== undefined || value === undefined) return;
      const match = options.find((option) => option.id === value);
      if (match) setUncontrolledInput(match.label);
    }, [inputValue, options, value]);

    const filtered = React.useMemo(() => {
      const query = text.trim().toLowerCase();
      if (!query) return options;
      return options.filter(
        (option) =>
          option.label.toLowerCase().includes(query) ||
          (option.description ?? "").toLowerCase().includes(query)
      );
    }, [options, text]);

    // Drop a stale active option whenever the visible list changes.
    React.useEffect(() => {
      setActiveIndex(-1);
    }, [text]);

    const setText = React.useCallback(
      (next: string) => {
        if (inputValue === undefined) setUncontrolledInput(next);
        onInputChange?.(next);
      },
      [inputValue, onInputChange]
    );

    const selectOption = React.useCallback(
      (option: ComboBoxOption) => {
        if (option.disabled) return;
        if (value === undefined) setUncontrolledValue(option.id);
        onValueChange?.(option.id);
        setText(option.label);
        setOpen(false);
        setActiveIndex(-1);
      },
      [onValueChange, setText, value]
    );

    const clear = React.useCallback(() => {
      if (value === undefined) setUncontrolledValue(null);
      onValueChange?.(null);
      setText("");
      setOpen(false);
      setActiveIndex(-1);
    }, [onValueChange, setText, value]);

    const moveActive = React.useCallback(
      (direction: 1 | -1) => {
        if (filtered.length === 0) return;
        setActiveIndex((current) => {
          let next = current + direction;
          for (let offset = 0; offset < filtered.length; offset += 1) {
            const candidate = ((next % filtered.length) + filtered.length) % filtered.length;
            if (!filtered[candidate]?.disabled) return candidate;
            next += direction;
          }
          return current;
        });
        setOpen(true);
      },
      [filtered]
    );

    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          if (!open) setOpen(true);
          moveActive(1);
          break;
        case "ArrowUp":
          event.preventDefault();
          if (!open) setOpen(true);
          moveActive(-1);
          break;
        case "Home":
          if (!open) break;
          event.preventDefault();
          setActiveIndex(filtered.findIndex((option) => !option.disabled));
          break;
        case "End":
          if (!open) break;
          event.preventDefault();
          setActiveIndex(
            filtered.reduce((last, option, index) => (option.disabled ? last : index), -1)
          );
          break;
        case "Enter":
          if (!open) break;
          event.preventDefault();
          if (activeIndex >= 0) {
            const option = filtered[activeIndex];
            if (option && !option.disabled) selectOption(option);
          }
          break;
        case "Escape":
          if (!open) break;
          event.preventDefault();
          setOpen(false);
          setActiveIndex(-1);
          break;
        case "Tab":
          setOpen(false);
          break;
        default:
          break;
      }
    };

    const activeOption = activeIndex >= 0 ? filtered[activeIndex] : undefined;
    const describedBy = [
      description && !error ? `${inputId}-description` : null,
      error ? `${inputId}-error` : null,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <Field label={label} error={error} htmlFor={inputId} required={required} className={className}>
        <div
          ref={rootRef}
          className="ui-combobox relative"
          onBlur={(event) => {
            onBlur?.(event);
            if (
              !event.defaultPrevented &&
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            ) {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          {...props}
        >
          <div className="relative">
            <Input
              ref={ref}
              id={inputId}
              type="text"
              role="combobox"
              name={name}
              value={text}
              placeholder={placeholder}
              disabled={disabled}
              required={required}
              autoComplete={autoComplete}
              variant={variant}
              invalid={invalid}
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={
                activeOption && !activeOption.disabled && open
                  ? `${listId}-option-${activeIndex}`
                  : undefined
              }
              aria-describedby={describedBy || undefined}
              className="pr-16"
              onChange={(event) => {
                setText(event.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onClick={() => setOpen(true)}
              onKeyDown={onKeyDown}
            />
            <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center">
              {text && !disabled ? (
                <Button
                  type="button"
                  variant="tertiary"
                  size="icon-sm"
                  aria-label={`Clear ${label ?? "selection"}`}
                  className="pointer-events-auto"
                  onClick={clear}
                >
                  <X size={14} aria-hidden />
                </Button>
              ) : null}
              <ChevronDown
                size={16}
                aria-hidden
                className={cn(
                  "mx-1 text-muted transition-transform",
                  open && "rotate-180"
                )}
              />
            </div>
          </div>
          {open && !disabled ? (
            <ul
              id={listId}
              role="listbox"
              aria-label={label ?? "Options"}
              className="ui-combobox__list absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-[var(--radius-lg)] border border-line bg-card p-1.5 text-foreground shadow-card"
            >
              {filtered.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted" role="presentation">
                  {emptyMessage}
                </li>
              ) : (
                filtered.map((option, index) => (
                  <li
                    key={option.id}
                    id={`${listId}-option-${index}`}
                    role="option"
                    aria-selected={option.id === selectedId}
                    aria-disabled={option.disabled || undefined}
                    data-active={index === activeIndex || undefined}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm text-foreground outline-none transition-colors",
                      "hover:bg-surface active:bg-secondary focus-visible:bg-primary-light focus-visible:text-primary",
                      index === activeIndex && "bg-primary-light text-primary",
                      option.disabled && "pointer-events-none opacity-40"
                    )}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(option)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{option.label}</span>
                      {option.description ? (
                        <span className="truncate text-xs text-muted">{option.description}</span>
                      ) : null}
                    </span>
                    {option.id === selectedId ? (
                      <Check size={14} className="shrink-0 text-primary" aria-hidden />
                    ) : null}
                  </li>
                ))
              )}
            </ul>
          ) : null}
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
ComboBox.displayName = "ComboBox";

export interface AutocompleteProps
  extends Omit<ComboBoxProps, "options" | "onValueChange" | "onSelect"> {
  /** Compatibility alias for `options`. */
  items?: ComboBoxOption[];
  /** Receives the selected id and the matching item. */
  onSelect?: (value: string | null, item: ComboBoxOption | null) => void;
}

/** Semantic alias over {@link ComboBox} using `items` / `onSelect` naming. */
export const Autocomplete = React.forwardRef<HTMLInputElement, AutocompleteProps>(
  ({ items = [], onSelect, ...props }, ref) => (
    <ComboBox
      {...props}
      ref={ref}
      options={items}
      onValueChange={(value) => {
        onSelect?.(value, items.find((item) => item.id === value) ?? null);
      }}
    />
  )
);
Autocomplete.displayName = "Autocomplete";
