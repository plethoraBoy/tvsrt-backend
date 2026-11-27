import * as React from "react";
import { cn } from "./cn";

export type TypographyVariant =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "body"
  | "small"
  | "caption"
  | "code";

export type TypographyColor =
  | "default"
  | "muted"
  | "subtle"
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "info";

const variantClasses: Record<TypographyVariant, string> = {
  h1: "text-[26px] font-semibold leading-tight tracking-[-0.02em]",
  h2: "text-2xl font-semibold leading-snug tracking-[-0.01em]",
  h3: "text-xl font-semibold leading-snug tracking-[-0.01em]",
  h4: "text-base font-semibold leading-snug",
  body: "text-sm leading-relaxed",
  small: "text-sm",
  caption: "text-xs leading-relaxed",
  code: "font-mono text-xs",
};

const colorClasses: Record<TypographyColor, string> = {
  default: "text-foreground",
  muted: "text-muted",
  subtle: "text-subtle",
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
};

export interface TypographyProps extends React.HTMLAttributes<HTMLElement> {
  /** Semantic element to render; defaults to `span`. */
  as?: React.ElementType;
  variant?: TypographyVariant;
  color?: TypographyColor;
}

/** Token-driven text primitive with an overridable semantic element. */
export const Typography = React.forwardRef<HTMLElement, TypographyProps>(
  (
    { as: Component = "span", variant = "body", color = "default", className, ...props },
    ref
  ) =>
    React.createElement(Component, {
      ...props,
      ref,
      className: cn(variantClasses[variant], colorClasses[color], className),
    })
);
Typography.displayName = "Typography";

export interface HeadingProps extends Omit<TypographyProps, "as" | "variant"> {
  /** Heading level; selects both the element and the default `hN` variant. */
  level?: 1 | 2 | 3 | 4;
  variant?: TypographyVariant;
}

export const Heading = React.forwardRef<HTMLElement, HeadingProps>(
  ({ level = 2, variant, ...props }, ref) => (
    <Typography
      ref={ref}
      as={`h${level}`}
      variant={variant ?? (`h${level}` as TypographyVariant)}
      {...props}
    />
  )
);
Heading.displayName = "Heading";

export type TextProps = TypographyProps;

export const Text = React.forwardRef<HTMLElement, TextProps>(
  ({ as = "span", variant = "body", ...props }, ref) => (
    <Typography ref={ref} as={as} variant={variant} {...props} />
  )
);
Text.displayName = "Text";

export type CodeProps = Omit<TypographyProps, "as" | "variant">;

export const Code = React.forwardRef<HTMLElement, CodeProps>((props, ref) => (
  <Typography ref={ref} as="code" variant="code" {...props} />
));
Code.displayName = "Code";
