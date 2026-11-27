import type { ImgHTMLAttributes } from "react";

// Import the canonical config by relative path: `@restaurant-pos/brand` is not in
// Next's `transpilePackages` list, and this package's manifest is owned elsewhere.
// The values remain the single source of truth in `brand/brand.config.json`.
import brandConfig from "../../../brand/brand.config.json";

export type BrandLogoVariant = "full" | "symbol";
/** Describes the surrounding surface, not the ink colour. */
export type BrandLogoTheme = "light" | "dark";

export interface BrandLogoProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  variant?: BrandLogoVariant;
  theme?: BrandLogoTheme;
}

type BrandAssetKey = keyof typeof brandConfig.assets;

const ASSET_KEY: Record<BrandLogoVariant, Record<BrandLogoTheme, BrandAssetKey>> = {
  // Light surfaces need the dark/ink logo; dark surfaces need the white logo.
  full: { light: "fullDark", dark: "fullWhite" },
  symbol: { light: "symbolDark", dark: "symbolWhite" },
};

const DEFAULT_WIDTH = 178;

function webAssetPath(assetPath: string): string {
  return `/${assetPath.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}

/** Width/height ratio of the exact trimmed canvas used by each variant. */
function aspectRatio(variant: BrandLogoVariant): number {
  return variant === "symbol"
    ? brandConfig.symbol.width / brandConfig.symbol.height
    : brandConfig.source.width / brandConfig.source.height;
}

/**
 * Framework-agnostic logo primitive using the official supplied variants.
 * `theme="light"` renders the dark logo for light backgrounds, and
 * `theme="dark"` renders the white logo for dark backgrounds. Explicit
 * width/height follow the matching full or trimmed symbol aspect ratio, so the
 * supplied identity is never stretched.
 */
export function BrandLogo({
  variant = "full",
  theme = "light",
  width = DEFAULT_WIDTH,
  height,
  alt = brandConfig.applicationName,
  className,
  ...rest
}: BrandLogoProps) {
  const src = webAssetPath(brandConfig.assets[ASSET_KEY[variant][theme]]);
  const resolvedHeight = height ?? Math.round(Number(width) / aspectRatio(variant));

  return (
    <img
      {...rest}
      src={src}
      alt={alt}
      width={width}
      height={resolvedHeight}
      className={["object-contain", className].filter(Boolean).join(" ")}
    />
  );
}
