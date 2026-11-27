// Import from the standalone palette/token module (never the barrel) so the
// preset cannot create a circular import for consumers of the package.
import { DESIGN_TOKENS, RESTAURANT_PALETTE } from "./palette";

/**
 * The single cross-platform Tailwind vocabulary. Web loads it with Tailwind 4's
 * `@config` directive; NativeWind/mobile loads the same object as a preset.
 * Keep it a plain object (no functions/plugins) so both loaders can consume it.
 *
 * Colours resolve through the runtime CSS variables first and use the concrete
 * RESTAURANT_PALETTE values as fallbacks, so a theme override stays live while
 * a client that has no token stylesheet still gets the correct brand colours.
 */
const token = (name: string, fallback: string) => `var(${name}, ${fallback})`;

const palette = RESTAURANT_PALETTE.light;

export const tailwindPreset = {
  content: [],
  theme: {
    extend: {
      colors: {
        background: token(DESIGN_TOKENS.color.background, palette.background),
        foreground: token(DESIGN_TOKENS.color.foreground, palette.foreground),
        card: token(DESIGN_TOKENS.color.card, palette.card),
        cardForeground: token(DESIGN_TOKENS.color.cardForeground, palette.cardForeground),
        primary: token(DESIGN_TOKENS.color.primary, palette.primary),
        primaryForeground: token(DESIGN_TOKENS.color.primaryForeground, palette.primaryForeground),
        secondary: token(DESIGN_TOKENS.color.secondary, palette.secondary),
        muted: token(DESIGN_TOKENS.color.muted, palette.muted),
        mutedForeground: token(DESIGN_TOKENS.color.mutedForeground, palette.mutedForeground),
        subtle: token(DESIGN_TOKENS.color.subtle, palette.subtle),
        accent: token(DESIGN_TOKENS.color.accent, palette.accent),
        destructive: token(DESIGN_TOKENS.color.destructive, palette.destructive),
        border: token(DESIGN_TOKENS.color.border, palette.border),
        divider: palette.divider,
        header: palette.header,
        navigation: palette.navigation,
        backdrop: palette.backdrop,
        input: token(DESIGN_TOKENS.color.input, palette.input),
        ring: token(DESIGN_TOKENS.color.ring, palette.ring),
        success: token(DESIGN_TOKENS.color.success, palette.success),
        warning: token(DESIGN_TOKENS.color.warning, palette.warning),
        info: token(DESIGN_TOKENS.color.info, palette.info),
        gold: palette.gold,
        sand: palette.sand,
        terracotta: palette.terracotta,
        dark: RESTAURANT_PALETTE.dark,
        brand: RESTAURANT_PALETTE.brand,
      },
      fontFamily: {
        sans: [token(DESIGN_TOKENS.font.sans, "Inter, system-ui, sans-serif")],
        tamil: [token(DESIGN_TOKENS.font.tamil, "Noto Sans Tamil, Inter, system-ui, sans-serif")],
      },
      fontSize: {
        /** 14px floor for body copy; smaller utilities are captions/metrics only. */
        body: ["0.875rem", { lineHeight: "1.5" }],
        base: ["0.875rem", { lineHeight: "1.5" }],
        micro: ["0.6875rem", { lineHeight: "1rem" }],
        caption: ["0.75rem", { lineHeight: "1.125rem" }],
      },
      spacing: {
        1: "4px",
        2: "8px",
        3: "12px",
        4: "16px",
        6: "24px",
        8: "32px",
      },
      borderRadius: {
        xs: token(DESIGN_TOKENS.radius.xs, "0.125rem"),
        sm: token(DESIGN_TOKENS.radius.sm, "0.25rem"),
        md: token(DESIGN_TOKENS.radius.md, "0.375rem"),
        lg: token(DESIGN_TOKENS.radius.lg, "0.5rem"),
        xl: token(DESIGN_TOKENS.radius.xl, "0.75rem"),
      },
      boxShadow: {
        sm: token(DESIGN_TOKENS.shadow.sm, "0 1px 2px rgb(15 23 42 / 5%)"),
        md: token(DESIGN_TOKENS.shadow.md, "0 4px 12px rgb(15 23 42 / 8%)"),
        lg: token(DESIGN_TOKENS.shadow.lg, "0 12px 32px rgb(15 23 42 / 12%)"),
      },
      minHeight: {
        /** Shared 44px minimum hit area for icon-only and touch controls. */
        touch: "44px",
        hit: "44px",
      },
      minWidth: {
        touch: "44px",
        hit: "44px",
      },
    },
  },
};

export default tailwindPreset;
