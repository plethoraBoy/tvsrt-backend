export const APPEARANCE_MODES = ["light", "dark", "system"] as const;
export type AppearanceMode = (typeof APPEARANCE_MODES)[number];

export const RESOLVED_THEMES = ["light", "dark"] as const;
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number];

export const LOCALES = ["en", "ta"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_APPEARANCE: AppearanceMode = "light";
export const DEFAULT_LOCALE: Locale = "en";

import { RESTAURANT_PALETTE } from "./palette";
export { DESIGN_TOKENS, RESTAURANT_PALETTE } from "./palette";

/** Values used by the no-flash boot script before the theme store hydrates. */
export const THEME_SCRIPT_FALLBACKS = {
  dark: RESTAURANT_PALETTE.dark,
  light: RESTAURANT_PALETTE.light,
  invalidColor: RESTAURANT_PALETTE.brand.black,
  contrastDark: RESTAURANT_PALETTE.light.foreground,
  contrastLight: RESTAURANT_PALETTE.light.card,
  mediaOverlay: RESTAURANT_PALETTE.light.foreground
} as const;

export const API_ROUTES = {
  auth: {
    login: "/auth/login",
    refresh: "/auth/refresh",
    logout: "/auth/logout",
    me: "/auth/me"
  },
  branches: "/branches",
  categories: "/categories",
  menuItems: "/menu-items",
  floors: "/floors",
  orders: "/orders",
  kitchen: "/kitchen/tickets",
  payments: "/payments",
  customers: "/customers",
  users: "/users",
  inventory: "/ingredients/inventory",
  reports: {
    dashboard: "/reports/dashboard",
    sales: "/reports/sales"
  }
} as const;

export const DEFAULT_API_BASE_URL = "/api";
export const DEFAULT_SOCKET_PATH = "/socket.io";

export { tailwindPreset } from "./tailwind-preset";
