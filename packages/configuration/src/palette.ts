export const DESIGN_TOKENS = {
  color: {
    background: "--background",
    foreground: "--foreground",
    card: "--card",
    cardForeground: "--card-foreground",
    primary: "--primary",
    primaryForeground: "--primary-foreground",
    secondary: "--secondary",
    muted: "--muted",
    mutedForeground: "--muted-foreground",
    subtle: "--subtle",
    accent: "--accent",
    destructive: "--destructive",
    border: "--border",
    input: "--input",
    ring: "--ring",
    success: "--success",
    warning: "--warning",
    info: "--info"
  },
  radius: {
    xs: "--radius-xs",
    sm: "--radius-sm",
    md: "--radius-md",
    lg: "--radius-lg",
    xl: "--radius-xl"
  },
  fontSize: {
    micro: "--font-size-micro",
    caption: "--font-size-caption",
    metric: "--font-size-metric"
  },
  control: {
    height: "--theme-control-height",
    minHitArea: "--theme-control-min-hit-area"
  },
  tracking: {
    label: "--tracking-label",
    labelWide: "--tracking-label-wide",
    code: "--tracking-code"
  },
  shadow: {
    sm: "--shadow-sm",
    md: "--shadow-md",
    lg: "--shadow-lg"
  },
  spacing: {
    page: "--space-page",
    panel: "--space-panel",
    card: "--space-card"
  },
  border: {
    strong: "--border-width-strong"
  },
  layout: {
    contentMaxWidth: "--layout-content-max-width",
    contentWideMaxWidth: "--layout-content-wide-max-width",
    sidebarMobileWidth: "--layout-sidebar-mobile-width",
    sidebarMobileViewportMax: "--layout-sidebar-mobile-viewport-max",
    menuTileMinWidth: "--layout-menu-tile-min-width",
    tableDetailMinWidth: "--layout-table-detail-min-width",
    posCartWidthSm: "--layout-pos-cart-width-sm",
    posCartWidthMd: "--layout-pos-cart-width-md",
    posCartWidthLg: "--layout-pos-cart-width-lg",
    posMenuRailWidthMd: "--layout-pos-menu-rail-width-md",
    posMenuRailWidthLg: "--layout-pos-menu-rail-width-lg",
    posBadgeMinWidthSm: "--layout-pos-badge-min-width-sm",
    posBadgeMinWidthLg: "--layout-pos-badge-min-width-lg",
    toastMaxWidth: "--layout-toast-max-width",
    toastCompactMaxWidth: "--layout-toast-compact-max-width",
    toastViewportWidth: "--layout-toast-viewport-width",
    modalMaxHeightLg: "--layout-modal-max-height-lg",
    modalMaxHeightXl: "--layout-modal-max-height-xl",
    adminDetailWidth: "--layout-admin-detail-width",
    filterActionsWidth: "--layout-filter-actions-width",
    tableSearchMinWidth: "--layout-table-search-min-width",
    tableDetailMediumWidth: "--layout-table-detail-medium-width",
    tableDetailWideWidth: "--layout-table-detail-wide-width",
    workspaceBuilderMaxWidth: "--layout-workspace-builder-max-width",
    workspaceDesignerMaxWidth: "--layout-workspace-designer-max-width",
    authMaxWidth: "--layout-auth-max-width",
    authFormMaxWidth: "--layout-auth-form-max-width",
    navResultsMaxHeight: "--layout-nav-results-max-height",
    searchResultsMaxHeight: "--layout-search-results-max-height",
    studioCategoriesWidth: "--layout-studio-categories-width",
    studioSettingsWidth: "--layout-studio-settings-width",
    sidebarExpandedOffset: "--layout-sidebar-expanded-offset",
    sheetWidth: "--layout-sheet-width"
  },
  zIndex: {
    stickyHeader: "--z-sticky-header",
    sheet: "--z-sheet",
    toast: "--z-toast",
    tooltip: "--z-tooltip",
    dialog: "--z-dialog",
    dialogForeground: "--z-dialog-foreground",
    dropdown: "--z-dropdown"
  },
  font: {
    sans: "--font-sans",
    tamil: "--font-tamil"
  }
} as const;

/**
 * Restaurant-first palette shared by web, SPA and native clients.
 * CSS-variable names stay in DESIGN_TOKENS; these are the concrete values.
 */
export const RESTAURANT_PALETTE = {
  light: {
    background: "#f8fafc",
    foreground: "#0f172a",
    card: "#ffffff",
    cardForeground: "#0f172a",
    primary: "#2563eb",
    primaryForeground: "#ffffff",
    secondary: "#f1f5f9",
    muted: "#f1f5f9",
    mutedForeground: "#475569",
    subtle: "#64748b",
    accent: "#eff6ff",
    destructive: "#b91c1c",
    border: "#e2e8f0",
    divider: "#f1f5f9",
    header: "#ffffff",
    navigation: "#ffffff",
    backdrop: "#0f172a",
    sidebar: "#ffffff",
    sidebarForeground: "#0f172a",
    sidebarMuted: "#334155",
    sidebarActive: "#dbeafe",
    sidebarBorder: "#64748b",
    sidebarIcon: "#334155",
    sidebarIndicator: "#2563eb",
    input: "#e2e8f0",
    ring: "#2563eb",
    success: "#15803d",
    warning: "#b45309",
    info: "#0369a1",
    gold: "#d97706",
    sand: "#f1f5f9",
    terracotta: "#dc2626"
  },
  dark: {
    background: "#0f172a",
    foreground: "#f8fafc",
    card: "#111827",
    cardForeground: "#f8fafc",
    primary: "#60a5fa",
    primaryForeground: "#0f172a",
    secondary: "#1e293b",
    muted: "#1e293b",
    mutedForeground: "#94a3b8",
    subtle: "#64748b",
    accent: "#1e293b",
    destructive: "#fca5a5",
    border: "#334155",
    divider: "#1e293b",
    header: "#111827",
    navigation: "#ffffff",
    backdrop: "#020617",
    sidebar: "#ffffff",
    sidebarForeground: "#0f172a",
    sidebarMuted: "#334155",
    sidebarActive: "#dbeafe",
    sidebarBorder: "#64748b",
    sidebarIcon: "#334155",
    sidebarIndicator: "#2563eb",
    input: "#334155",
    ring: "#60a5fa",
    success: "#86efac",
    warning: "#fcd34d",
    info: "#93c5fd",
    gold: "#fbbf24",
    sand: "#1e293b",
    terracotta: "#f87171"
  },
  brand: {
    charcoal: "#111827",
    forest: "#1e293b",
    forestDeep: "#111827",
    ivory: "#ffffff",
    black: "#000000",
    sand: "#f1f5f9",
    terracotta: "#dc2626",
    gold: "#d97706"
  }
} as const;
