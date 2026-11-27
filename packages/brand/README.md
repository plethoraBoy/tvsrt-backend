# `@restaurant-pos/brand`

Single source of truth for Skyview branding across web, desktop and mobile.

The canonical asset library is the repo-level [`brand/`](../../brand/) directory and
[`brand/brand.config.json`](../../brand/brand.config.json). This package **imports that JSON
directly** (the workspace `tsconfig.base.json` enables `resolveJsonModule`) and does not
duplicate names, colours, or paths. Do not hand-edit generated assets in `brand/`.

## Exports

```ts
import {
  brandConfig, // typed mirror of brand/brand.config.json
  brandAsset, // canonical repo-relative path
  webBrandAsset, // public URL path
  desktopBrandAsset, // Electron asset path
  mobileBrandAsset, // Expo/Metro asset path
  type BrandAssetKey,
  type BrandConfig,
} from "@restaurant-pos/brand";
```

`BrandAssetKey` is `keyof brandConfig.assets`:
`fullWhite`, `fullDark`, `symbolWhite`, `symbolDark`, `favicon`, `faviconIco`,
`appIcon`, `androidAdaptiveForeground`, `androidAdaptiveBackground`,
`notificationIcon`, `print`.

Example output for `fullWhite`:

| Helper | Result |
| --- | --- |
| `brandAsset("fullWhite")` | `brand/svg/logo-white.svg` |
| `webBrandAsset("fullWhite")` | `/brand/svg/logo-white.svg` |
| `webBrandAsset("fullWhite", { basePath: "/pos" })` | `/pos/brand/svg/logo-white.svg` |
| `desktopBrandAsset("appIcon")` | `assets/brand/icons/app-icon-512.png` |
| `desktopBrandAsset("appIcon", { appPath: app.getAppPath() })` | `<appPath>/assets/brand/icons/app-icon-512.png` |
| `mobileBrandAsset("appIcon")` | `assets/brand/icons/app-icon-512.png` |
| `mobileBrandAsset("appIcon", { prefix: "./" })` | `./assets/brand/icons/app-icon-512.png` |

Use `brandConfig.restaurantName` ("Sky View"), `brandConfig.applicationName` ("Skyview POS"),
`brandConfig.shortName` ("Skyview"), `brandConfig.tagline` ("Restaurant Management") and
`brandConfig.colors` instead of hard-coded strings/hex values.

## Syncing assets into apps

The canonical library is not copied automatically. Run the idempotent script whenever
`brand/` changes:

```bash
# from the repo root; no install required
node packages/brand/scripts/sync-brand-assets.mjs

# or after `yarn install` links the workspace
yarn workspace @restaurant-pos/brand sync:assets
```

It copies `brand/svg`, `brand/png`, `brand/icons` and `brand.config.json`, preserving
exact filenames and folder structure, into:

- `apps/web/public/brand/` → served at `/brand/...`
- `apps/desktop/assets/brand/` → Electron app assets
- `apps/mobile/assets/brand/` → Expo/Metro bundled assets

The internal `brand/source/` folder (the original supplied vector) is intentionally
not copied. Treat the three destinations as generated output — never edit them by hand.

> This script has been created but intentionally **not run** by the branding work;
> whoever owns the app change should run it before building.

## Consuming from each app

### Web (Next.js)

Add `@restaurant-pos/brand` to `apps/web/package.json` dependencies and to
`transpilePackages` in `apps/web/next.config.ts`, then:

```tsx
import Image from "next/image";
import { brandConfig, webBrandAsset } from "@restaurant-pos/brand";

<Image
  src={webBrandAsset("fullDark")}
  alt={brandConfig.applicationName}
  width={178}
  height={127}
  style={{ objectFit: "contain" }}
/>;
```

Alternatively use the shared `<BrandLogo />` primitive from `@restaurant-pos/ui`
(plain `<img>`, `object-contain`, intrinsic `578:412` defaults):

```tsx
import { BrandLogo } from "@restaurant-pos/ui";

<BrandLogo variant="full" theme="light" />;
```

`theme` describes the **surrounding surface**: `light` surfaces use the dark logo,
`dark` surfaces use the white logo. Both variants keep the official 578×412 canvas;
never crop or stretch them.

### Desktop (Electron)

Add the workspace dependency and use `desktopBrandAsset` with Electron's app path:

```ts
import path from "node:path";
import { desktopBrandAsset } from "@restaurant-pos/brand";

const iconPath = path.join(app.getAppPath(), desktopBrandAsset("faviconIco"));
```

### Mobile (Expo / React Native)

Add the workspace dependency and use `mobileBrandAsset` to derive the local path,
but keep a **static** require map in the mobile app (Metro cannot bundle a
runtime-computed string):

```tsx
import { mobileBrandAsset } from "@restaurant-pos/brand";

// Static literal required by Metro; the shared helper documents the canonical path.
const brandImages = {
  appIcon: require("./assets/brand/icons/app-icon-512.png"),
  symbolWhite: require("./assets/brand/png/logo-symbol-white-512.png"),
};

// For tooling/native config that accepts a path string:
console.log(mobileBrandAsset("notificationIcon"));
```

## Notes / caveats

- Because this is a new workspace, run `yarn install` once so Yarn links
  `@restaurant-pos/brand` into `node_modules` for app imports and typechecks.
- `packages/ui/src/brand.tsx` imports the canonical JSON by relative path rather than
  importing `@restaurant-pos/brand`; Next's `transpilePackages` list currently does
  not include the brand package, and the UI package manifest is owned elsewhere.
  The values are still the same canonical config — no third source of truth.
- Never generate a substitute logo or alter the supplied variants; all variants are
  derived from the official `logo-white.svg` source.
