import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Pure filesystem consistency check for B-06: no Prisma client or database connection is used.
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(backendRoot, "..");
const activeSchema = readFileSync(path.join(backendRoot, "prisma", "schema.prisma"), "utf8");

function fieldType(model: string, field: string): string | undefined {
  const modelBlock = activeSchema.match(
    new RegExp(`(?:^|\\n)model\\s+${model}\\s*\\{([\\s\\S]*?)\\n\\}`)
  );
  if (!modelBlock) throw new Error(`Model ${model} is missing from the active schema`);
  return modelBlock[1].match(new RegExp(`^\\s*${field}\\s+([A-Za-z]+)`, "m"))?.[1];
}

function scriptsOf(packageJsonPath: string): Record<string, string> {
  const packageJson = JSON.parse(readFileSync(path.join(repoRoot, packageJsonPath), "utf8")) as {
    scripts?: Record<string, string>;
  };
  return packageJson.scripts ?? {};
}

describe("Prisma schema governance (B-06)", () => {
  it("declares postgresql as the active datasource provider", () => {
    const datasource = activeSchema.match(/(?:^|\n)datasource\s+db\s*\{([\s\S]*?)\n\}/);
    expect(datasource?.[1]).toMatch(/provider\s*=\s*"postgresql"/);
    expect(activeSchema).not.toMatch(/provider\s*=\s*"sqlite"/);
    const lock = readFileSync(path.join(backendRoot, "prisma", "migrations", "migration_lock.toml"), "utf8");
    expect(lock).toMatch(/provider\s*=\s*"postgresql"/);
  });

  it("keeps the page access grant model aligned with the global guard vocabulary", () => {
    expect(fieldType("PageAccessGrant", "pageKey")).toBe("String");
    expect(fieldType("PageAccessGrant", "permissionKey")).toBe("String");
    expect(fieldType("PageAccessGrant", "subjectType")).toBe("String");
    expect(fieldType("PageAccessGrant", "effect")).toBe("String");
  });

  it("keeps representative money fields as Decimal in the active schema", () => {
    const moneyFields: Array<[string, string]> = [
      ["Order", "subtotal"],
      ["Order", "discount"],
      ["Order", "total"],
      ["OrderItem", "unitPrice"],
      ["OrderItem", "tax"],
      ["OrderItem", "total"],
      ["Payment", "amount"],
    ];
    for (const [model, field] of moneyFields) {
      expect(fieldType(model, field), `${model}.${field}`).toBe("Decimal");
    }
    expect(activeSchema).not.toMatch(/\bFloat\b/);
  });

  it("does not reference archived schemas from backend or root package scripts", () => {
    const archivedSchemaReference = /database[\\/]schema[^"'\s]*\.prisma/;
    for (const packageJsonPath of ["backend/package.json", "package.json"]) {
      const offending = Object.entries(scriptsOf(packageJsonPath)).filter(([, command]) =>
        archivedSchemaReference.test(command)
      );
      expect(offending, `${packageJsonPath} scripts`).toEqual([]);
    }
  });
});
