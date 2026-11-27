import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createNestApp } from "../src/nest/main.js";
import { PrismaService } from "../src/nest/prisma/prisma.service.js";
import {
  SYSTEM_THEME_DEFAULTS,
  mergeThemeConfig,
  themeConfigKey,
} from "../src/nest/settings/settings.service.js";
import { themeProfilePayloadSchema } from "../src/nest/enterprise/enterprise.schemas.js";

describe("scoped theme configuration", () => {
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    app = await createNestApp();
    await app.init();
    const login = await request(app.getHttpServer())
      .post("/api/auth/login")
      .send({ email: "admin@pos.com", password: "password123" });
    expect(login.status).toBe(200);
    token = login.body.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Only the namespace owned by this feature is cleared; every other
    // Setting row (and every business record) is left untouched.
    await app.get(PrismaService).setting.deleteMany({ where: { key: { startsWith: "theme:" } } });
  });

  const get = (query: Record<string, string>) =>
    request(app.getHttpServer()).get("/api/settings/theme-config").query(query).set("Authorization", `Bearer ${token}`);
  const put = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).put("/api/settings/theme-config").set("Authorization", `Bearer ${token}`).send(body);
  const del = (query: Record<string, string>) =>
    request(app.getHttpServer()).delete("/api/settings/theme-config").query(query).set("Authorization", `Bearer ${token}`);

  it("uses only the four documented Setting namespaces", () => {
    expect(themeConfigKey({ scope: "global" })).toBe("theme:global");
    expect(themeConfigKey({ scope: "module", moduleId: "serviceOperations" })).toBe(
      "theme:module:serviceOperations",
    );
    expect(themeConfigKey({ scope: "page", pageKey: "posTerminal" })).toBe("theme:page:posTerminal");
    expect(themeConfigKey({ scope: "component", pageKey: "posTerminal", componentId: "button" })).toBe(
      "theme:component:posTerminal:button",
    );
  });

  it("executes deep merge with component > page > module > global > system precedence", () => {
    const merged = mergeThemeConfig(
      mergeThemeConfig(
        { ...(SYSTEM_THEME_DEFAULTS as Record<string, unknown>), density: "compact" },
        { themeName: "Global", colors: { light: { background: "#111111" } } },
      ),
      { themeName: "POS Page", components: { button: { light: { radius: 14 } } } },
    );
    const final = mergeThemeConfig(merged, { themeName: "Button", components: { button: { light: { radius: 99 } } } });
    expect(final.themeName).toBe("Button");
    expect((final.colors as Record<string, Record<string, string>>).light.background).toBe("#111111");
    expect((final.components as Record<string, Record<string, Record<string, number>>>).button.light.radius).toBe(99);
  });

  it("applies a global save and keeps other pages isolated", async () => {
    const before = await get({ scope: "page", pageKey: "orderManagement" });
    expect(before.status).toBe(200);
    expect(before.body.effective.themeName).toBe(SYSTEM_THEME_DEFAULTS.themeName);

    const saved = await put({
      scope: "global",
      value: { themeName: "Global", density: "compact", colors: { light: { background: "#111111" } } },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ key: "theme:global", scope: "global", version: 1 });

    const global = await get({ scope: "global" });
    expect(global.body.effective.themeName).toBe("Global");
    expect(global.body.effective.density).toBe("compact");
    expect(global.body.effective.colors.light.background).toBe("#111111");
    expect(global.body.layers.sources.themeName).toBe("global");

    const other = await get({ scope: "page", pageKey: "orderManagement" });
    expect(other.body.effective.themeName).toBe("Global");
    expect(other.body.layers.page).toBeNull();
  });

  it("keeps a page override local to that page and reports its source", async () => {
    await put({ scope: "global", value: { themeName: "Global" } });
    await put({ scope: "page", pageKey: "posTerminal", value: { themeName: "POS Page" } });

    const pos = await get({ scope: "page", pageKey: "posTerminal" });
    expect(pos.body.effective.themeName).toBe("POS Page");
    expect(pos.body.layers.sources.themeName).toBe("page");
    expect(pos.body.layers.inherited.themeName).toBe("Global");
    expect(pos.body.layers.global.value.themeName).toBe("Global");

    const other = await get({ scope: "page", pageKey: "orderManagement" });
    expect(other.body.effective.themeName).toBe("Global");
    expect(other.body.layers.sources.themeName).toBe("global");
  });

  it("keeps a component override local to one page+component while inheriting global tokens", async () => {
    await put({
      scope: "global",
      value: { themeName: "Global", colors: { light: { background: "#111111" } } },
    });
    await put({ scope: "page", pageKey: "posTerminal", value: { themeName: "POS Page" } });
    await put({
      scope: "component",
      pageKey: "posTerminal",
      componentId: "button",
      value: { themeName: "Button", components: { button: { light: { radius: 99 } } } },
    });

    const button = await get({ scope: "component", pageKey: "posTerminal", componentId: "button" });
    expect(button.body.effective.themeName).toBe("Button");
    expect(button.body.effective.colors.light.background).toBe("#111111");
    expect(button.body.effective.components.button.light.radius).toBe(99);
    expect(button.body.layers.sources.themeName).toBe("component");
    expect(button.body.layers.sources.density).toBe("system");
    expect(button.body.layers.inherited.themeName).toBe("POS Page");

    const card = await get({ scope: "component", pageKey: "posTerminal", componentId: "card" });
    expect(card.body.effective.themeName).toBe("POS Page");
    expect(card.body.effective.components?.button?.light?.radius).toBeUndefined();

    const otherPage = await get({ scope: "component", pageKey: "orderManagement", componentId: "button" });
    expect(otherPage.body.effective.themeName).toBe("Global");
    expect(otherPage.body.effective.components?.button?.light?.radius).toBeUndefined();
  });

  it("honours module scope between global and page", async () => {
    await put({ scope: "global", value: { themeName: "Global" } });
    await put({ scope: "module", moduleId: "reportsBi", value: { themeName: "Reports Module" } });
    await put({ scope: "page", pageKey: "salesReports", value: { density: "spacious" } });

    const reports = await get({ scope: "page", pageKey: "salesReports", moduleId: "reportsBi" });
    expect(reports.body.effective.themeName).toBe("Reports Module");
    expect(reports.body.effective.density).toBe("spacious");
    expect(reports.body.layers.sources.themeName).toBe("module");
    expect(reports.body.layers.sources.density).toBe("page");

    const pos = await get({ scope: "page", pageKey: "posTerminal", moduleId: "serviceOperations" });
    expect(pos.body.effective.themeName).toBe("Global");
  });

  it("rejects a stale expectedVersion and increments version on each save", async () => {
    const first = await put({ scope: "global", value: { themeName: "One" }, expectedVersion: 0 });
    expect(first.status).toBe(200);
    expect(first.body.version).toBe(1);

    const stale = await put({ scope: "global", value: { themeName: "Stale" }, expectedVersion: 0 });
    expect(stale.status).toBe(409);

    const second = await put({ scope: "global", value: { themeName: "Two" }, expectedVersion: 1 });
    expect(second.status).toBe(200);
    expect(second.body.version).toBe(2);
    expect((await get({ scope: "global" })).body.effective.themeName).toBe("Two");
  });

  it("resets only the requested scope", async () => {
    await put({ scope: "global", value: { themeName: "Global" } });
    await put({ scope: "page", pageKey: "posTerminal", value: { themeName: "POS Page" } });
    await put({
      scope: "component",
      pageKey: "posTerminal",
      componentId: "button",
      value: { themeName: "Button" },
    });

    const reset = await del({ scope: "component", pageKey: "posTerminal", componentId: "button" });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ key: "theme:component:posTerminal:button", removed: true });

    expect(
      (await get({ scope: "component", pageKey: "posTerminal", componentId: "button" })).body.effective.themeName,
    ).toBe("POS Page");
    expect((await get({ scope: "page", pageKey: "posTerminal" })).body.effective.themeName).toBe("POS Page");
    expect((await get({ scope: "global" })).body.effective.themeName).toBe("Global");
  });

  it("validates scope identifiers via zod", async () => {
    const missing = await put({ scope: "page", value: { themeName: "Bad" } });
    expect(missing.status).toBe(400);
    const invalid = await get({ scope: "component", pageKey: "posTerminal" });
    expect(invalid.status).toBe(400);
  });
});

describe("theme profile payload contract", () => {
  it("accepts and fully persists the current web payload", () => {
    const payload = {
      schema: "skyview-theme-profile",
      version: 1,
      config: { version: 2, themeName: "Persisted", colors: { light: { background: "#123456" } } },
      library: { themes: [{ id: "t1", name: "Saved" }], recentIds: ["t1"], defaultThemeId: null },
    };
    const parsed = themeProfilePayloadSchema.parse(payload);
    expect(parsed).toEqual(payload);
    expect(parsed.config).toEqual(payload.config);
    expect(parsed.library).toEqual(payload.library);
  });

  it("still accepts the legacy token-map payload", () => {
    const legacy = { version: "1", global: { background: "#ffffff" }, components: { button: { color: "#000000" } } };
    expect(themeProfilePayloadSchema.parse(legacy)).toEqual(legacy);
  });

  it("persists the full payload through the real enterprise API", async () => {
    const app = await createNestApp();
    await app.init();
    try {
      const login = await request(app.getHttpServer())
        .post("/api/auth/login")
        .send({ email: "admin@pos.com", password: "password123" });
      const token = login.body.accessToken as string;
      const payload = {
        schema: "skyview-theme-profile",
        version: 1,
        config: { version: 2, themeName: "Via API" },
        library: { themes: [], recentIds: [], defaultThemeId: null },
      };
      const created = await request(app.getHttpServer())
        .post("/api/enterprise/resources/themeProfiles")
        .set("Authorization", `Bearer ${token}`)
        .send({ name: "Agent 5 contract test", code: "agent5-contract", status: "ACTIVE", payload });
      expect(created.status).toBe(201);
      expect(created.body.payload).toEqual(payload);

      const fetched = await request(app.getHttpServer())
        .get(`/api/enterprise/resources/themeProfiles/${created.body.id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.payload.config).toEqual(payload.config);
      expect(fetched.body.payload.library).toEqual(payload.library);
    } finally {
      await app.close();
    }
  });
});
