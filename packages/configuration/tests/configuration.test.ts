import { describe, expect, it } from "vitest";
import {
  APPEARANCE_MODES,
  DEFAULT_APPEARANCE,
  DEFAULT_LOCALE,
  DESIGN_TOKENS,
  LOCALES,
  RESTAURANT_PALETTE,
  THEME_SCRIPT_FALLBACKS
} from "../src/index";

describe("configuration contract", () => {
  it("exposes exactly three appearance modes", () => {
    expect(APPEARANCE_MODES).toEqual(["light", "dark", "system"]);
    expect(DEFAULT_APPEARANCE).toBe("light");
  });

  it("exposes exactly the supported locales", () => {
    expect(LOCALES).toEqual(["en", "ta"]);
    expect(DEFAULT_LOCALE).toBe("en");
  });

  it("names semantic design tokens for component styling", () => {
    expect(DESIGN_TOKENS.radius.xs).toBe("--radius-xs");
    expect(DESIGN_TOKENS.fontSize.micro).toBe("--font-size-micro");
    expect(DESIGN_TOKENS.tracking.labelWide).toBe("--tracking-label-wide");
    expect(DESIGN_TOKENS.border.strong).toBe("--border-width-strong");
    expect(DESIGN_TOKENS.layout.contentMaxWidth).toBe("--layout-content-max-width");
    expect(DESIGN_TOKENS.zIndex.sheet).toBe("--z-sheet");
  });

  it("derives no-flash theme fallbacks from the shared palette", () => {
    expect(THEME_SCRIPT_FALLBACKS.light).toBe(RESTAURANT_PALETTE.light);
    expect(THEME_SCRIPT_FALLBACKS.dark).toBe(RESTAURANT_PALETTE.dark);
    expect(THEME_SCRIPT_FALLBACKS.invalidColor).toBe(RESTAURANT_PALETTE.brand.black);
  });
});
