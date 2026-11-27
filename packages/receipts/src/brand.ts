import { brandConfig } from "@restaurant-pos/brand";

/**
 * Canonical print branding from the shared brand config. These values are
 * library defaults only: callers may override them per receipt without
 * changing any rendering behaviour.
 */
export const DEFAULT_RESTAURANT_NAME = brandConfig.restaurantName;
export const DEFAULT_APPLICATION_NAME = brandConfig.applicationName;
export const DEFAULT_PRINT_LOGO_PATH = brandConfig.assets.print.replace(/^\/+/, "");

/** Optional branding a caller can attach to a receipt source. */
export interface ReceiptBranding {
  /** Restaurant name printed as the receipt/report header. */
  readonly brandName?: string;
  /** Inline print logo (for example `data:image/png;base64,...`). */
  readonly logoDataUrl?: string;
  /** Repo-relative or absolute print logo path for file-based renderers. */
  readonly logoPath?: string;
}

/** Branding after defaults have been applied. */
export interface ResolvedReceiptBranding {
  readonly brandName: string;
  readonly logoDataUrl?: string;
  readonly logoPath: string;
}

const IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/iu;

/** Only inline image data URLs are safe to place in an HTML `src` attribute. */
export function isImageDataUrl(value: string | undefined): boolean {
  return typeof value === "string" && IMAGE_DATA_URL.test(value);
}

/** Returns the caller's restaurant name, falling back to the canonical brand. */
export function resolveBrandName(branding: ReceiptBranding | undefined): string {
  const name = branding?.brandName?.trim();
  return name && name.length > 0 ? name : DEFAULT_RESTAURANT_NAME;
}

/** Applies canonical defaults; missing logos never throw or distort output. */
export function resolveBranding(branding: ReceiptBranding | undefined): ResolvedReceiptBranding {
  const logoDataUrl = branding?.logoDataUrl?.trim();
  const logoPath = branding?.logoPath?.trim();
  return {
    brandName: resolveBrandName(branding),
    ...(logoDataUrl && isImageDataUrl(logoDataUrl) ? { logoDataUrl } : {}),
    logoPath: logoPath && logoPath.length > 0 ? logoPath : DEFAULT_PRINT_LOGO_PATH,
  };
}
