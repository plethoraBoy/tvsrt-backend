import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { parseJsonValue, serializeJsonValue } from "../common/json-value";
import type { ThemeConfigScopeName } from "../common/write-schemas";

export interface SettingRecord {
  key: string;
  value: unknown;
}

export type ThemeConfigScope = ThemeConfigScopeName;

export interface ThemeConfigSelector {
  scope: ThemeConfigScope;
  moduleId?: string;
  pageKey?: string;
  componentId?: string;
}

/**
 * Envelope stored as the JSON text of a `Setting.value`.
 *
 * The config patch lives in `value`; `version` increments on every write and
 * `updatedAt` is an ISO timestamp. Both are used for optimistic concurrency so
 * a stale browser tab cannot silently overwrite a newer save.
 */
export interface ThemeConfigEnvelope {
  key: string;
  scope: ThemeConfigScope;
  value: Record<string, unknown>;
  version: number;
  updatedAt: string;
}

export const THEME_CONFIG_KEY_PREFIX = "theme:";

/** The only four namespaces used for scoped theme configuration. */
export function themeConfigKey(selector: ThemeConfigSelector): string {
  switch (selector.scope) {
    case "global":
      return `${THEME_CONFIG_KEY_PREFIX}global`;
    case "module":
      return `${THEME_CONFIG_KEY_PREFIX}module:${selector.moduleId}`;
    case "page":
      return `${THEME_CONFIG_KEY_PREFIX}page:${selector.pageKey}`;
    case "component":
      return `${THEME_CONFIG_KEY_PREFIX}component:${selector.pageKey}:${selector.componentId}`;
  }
}

/**
 * Server-side system defaults. The complete `DEFAULT_THEME_BUILDER_CONFIG` and
 * the component CSS-variable defaults remain owned by the single web engine
 * (`themeBuilderStore.ts` / `componentRegistry.ts`); the web client merges
 * those locally with `effective`. These are the stable top-level fallbacks the
 * API itself guarantees when no Setting row exists.
 */
export const SYSTEM_THEME_DEFAULTS: Record<string, unknown> = Object.freeze({
  version: 2,
  themeName: "Balanced",
  appearance: "light",
  density: "comfortable",
  components: {},
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Deep-merge a config patch over a base. Plain objects merge recursively;
 * every other value (including arrays) replaces. `null` removes a key, which
 * lets a partial patch express "reset this override" without a full rewrite.
 */
export function mergeThemeConfig(
  base: Record<string, unknown>,
  patch: Record<string, unknown> | null | undefined,
  sources?: Record<string, string>,
  sourceName?: string,
): Record<string, unknown> {
  const output: Record<string, unknown> = { ...base };
  if (!patch) return output;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete output[key];
      continue;
    }
    if (isPlainObject(value) && isPlainObject(output[key])) {
      output[key] = mergeThemeConfig(
        output[key] as Record<string, unknown>,
        value,
        sources,
        sourceName,
      );
    } else {
      output[key] = cloneJson(value);
    }
    if (sources && sourceName) sources[key] = sourceName;
  }
  return output;
}

/**
 * Flatten a merged config into `dot.path -> scope` so callers can see exactly
 * which layer supplied each value.
 */
export function describeConfigSources(
  config: Record<string, unknown>,
  prefix = "",
  output: Record<string, string> = {},
): Record<string, string> {
  for (const [key, value] of Object.entries(config)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) describeConfigSources(value, path, output);
    else output[path] = "system";
  }
  return output;
}

function toEnvelope(raw: unknown, key: string, scope: ThemeConfigScope): ThemeConfigEnvelope | null {
  if (!isPlainObject(raw)) return null;
  // Legacy/plain configs written directly through PUT /settings/:key are
  // accepted as version 0 patches rather than being discarded.
  if (!isPlainObject(raw.value)) {
    return {
      key,
      scope,
      value: cloneJson(raw),
      version: typeof raw.version === "number" ? raw.version : 0,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    };
  }
  return {
    key,
    scope,
    value: cloneJson(raw.value),
    version: typeof raw.version === "number" ? raw.version : 0,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

export interface ThemeConfigLayers {
  /** Every layer's stored envelope (or null when the scope has no override). */
  global: ThemeConfigEnvelope | null;
  module: ThemeConfigEnvelope | null;
  page: ThemeConfigEnvelope | null;
  component: ThemeConfigEnvelope | null;
  /** Effective config with the selected scope excluded (the edit baseline). */
  inherited: Record<string, unknown>;
  /** `dot.path -> scope` for the effective config. */
  sources: Record<string, string>;
  keys: Record<ThemeConfigScope, string>;
}

export interface ThemeConfigResult {
  effective: Record<string, unknown>;
  layers: ThemeConfigLayers;
}

@Injectable()
export class SettingsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private toRecord(setting: { key: string; value: string }): SettingRecord {
    return { key: setting.key, value: parseJsonValue(setting.value) };
  }

  async list(key?: string): Promise<SettingRecord | SettingRecord[]> {
    if (key) {
      const setting = await this.prisma.setting.findUnique({ where: { key } });
      if (!setting) throw new NotFoundException(`Setting ${key} not found`);
      return this.toRecord(setting);
    }
    const settings = await this.prisma.setting.findMany({ orderBy: { key: "asc" } });
    return settings.map((setting) => this.toRecord(setting));
  }

  async upsert(key: string, value: unknown): Promise<SettingRecord> {
    const encoded = serializeJsonValue(value);
    const setting = await this.prisma.setting.upsert({
      where: { key },
      update: { value: encoded },
      create: { key, value: encoded },
    });
    return this.toRecord(setting);
  }

  /** Resolve the effective config for one scope plus its provenance layers. */
  async getThemeConfig(selector: ThemeConfigSelector): Promise<ThemeConfigResult> {
    const keys: Record<ThemeConfigScope, string> = {
      global: themeConfigKey({ scope: "global" }),
      module: selector.moduleId
        ? themeConfigKey({ scope: "module", moduleId: selector.moduleId })
        : "",
      page: selector.pageKey ? themeConfigKey({ scope: "page", pageKey: selector.pageKey }) : "",
      component:
        selector.pageKey && selector.componentId
          ? themeConfigKey({ scope: "component", pageKey: selector.pageKey, componentId: selector.componentId })
          : "",
    };
    const wanted = Object.values(keys).filter(Boolean);
    const rows = wanted.length
      ? await this.prisma.setting.findMany({ where: { key: { in: wanted } } })
      : [];
    const byKey = new Map(rows.map((row) => [row.key, parseJsonValue(row.value)]));

    const layers: ThemeConfigLayers = {
      global: toEnvelope(byKey.get(keys.global), keys.global, "global"),
      module: keys.module ? toEnvelope(byKey.get(keys.module), keys.module, "module") : null,
      page: keys.page ? toEnvelope(byKey.get(keys.page), keys.page, "page") : null,
      component: keys.component
        ? toEnvelope(byKey.get(keys.component), keys.component, "component")
        : null,
      inherited: {},
      sources: {},
      keys,
    };

    const sources: Record<string, string> = {};
    let effective = cloneJson(SYSTEM_THEME_DEFAULTS);
    for (const name of ["global", "module", "page", "component"] as ThemeConfigScope[]) {
      if (name === selector.scope) continue;
      const envelope = layers[name];
      if (!envelope) continue;
      effective = mergeThemeConfig(effective, envelope.value, sources, name);
    }
    layers.inherited = effective;
    layers.sources = describeConfigSources(effective);

    const selected = layers[selector.scope];
    if (selected) effective = mergeThemeConfig(effective, selected.value, sources, selector.scope);
    // `sources` records the contributing scope for every leaf touched by any
    // layer; it supersedes the `system` baseline recorded above.
    layers.sources = { ...layers.sources, ...sources };
    return { effective, layers };
  }

  /** Write ONLY the selected scope's Setting row; never merge into global. */
  async writeThemeConfig(
    selector: ThemeConfigSelector,
    value: Record<string, unknown>,
    expectedVersion?: number,
  ): Promise<ThemeConfigEnvelope> {
    const key = themeConfigKey(selector);
    const existingRow = await this.prisma.setting.findUnique({ where: { key } });
    const existing = toEnvelope(parseJsonValue(existingRow?.value ?? null), key, selector.scope);
    const currentVersion = existing?.version ?? 0;
    if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
      throw new ConflictException({
        message: `Theme config ${key} changed (expected version ${expectedVersion}, found ${currentVersion})`,
        currentVersion,
        key,
      });
    }
    const envelope: ThemeConfigEnvelope = {
      key,
      scope: selector.scope,
      value: cloneJson(value),
      version: currentVersion + 1,
      updatedAt: new Date().toISOString(),
    };
    await this.prisma.setting.upsert({
      where: { key },
      update: { value: serializeJsonValue(envelope) },
      create: { key, value: serializeJsonValue(envelope) },
    });
    return envelope;
  }

  /** Remove the selected scope's override, leaving every other row untouched. */
  async resetThemeConfig(selector: ThemeConfigSelector): Promise<{ key: string; removed: boolean }> {
    const key = themeConfigKey(selector);
    const result = await this.prisma.setting.deleteMany({ where: { key } });
    return { key, removed: result.count > 0 };
  }
}
