import { Inject, Injectable } from "@nestjs/common";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { scopedBranchId } from "../common/branch-scope";
import { assertEnterprisePermission } from "./enterprise-authorization";
import { requireDescriptor, type EnterpriseContext } from "./enterprise.context";
import type { EnterpriseDescriptor } from "./enterprise.registry";

type Row = Record<string, unknown>;
interface SystemSection {
  title: string;
  rows: Row[];
  metrics?: Row;
}

export interface EnterpriseSystemState {
  key: string;
  status: string;
  generatedAt: string;
  sections: SystemSection[];
}

const REDACTIONS = [
  /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s'"<>]+/gi,
  /file:[^\s'"<>]+\.(?:db|sqlite|sqlite3)/gi,
  /\b(?:password|passwd|secret|token|api[_-]?key|authorization)\b\s*[:=]\s*[^\s,;"']+/gi,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
];

/** Never leak connection strings, credentials, tokens or raw stack traces. */
function safeText(value: unknown, max = 400): string | null {
  if (value === null || value === undefined) return null;
  let text = typeof value === "string" ? value : JSON.stringify(value);
  if (typeof text !== "string") return null;
  for (const pattern of REDACTIONS) text = text.replace(pattern, "[redacted]");
  text = text.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function eventBranch(value: unknown): string | null {
  const branchId = asRecord(value).branchId;
  return typeof branchId === "string" ? branchId : null;
}

function matchesBranch(rowBranch: string | null, branchId: string | null): boolean {
  return !branchId || rowBranch === branchId;
}

@Injectable()
export class EnterpriseSystemService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  async generate(context: EnterpriseContext, key: string): Promise<EnterpriseSystemState> {
    const descriptor = requireDescriptor(key, "system");
    await assertEnterprisePermission(this.prisma, context, descriptor);
    const branchId = scopedBranchId(context.user) ?? null;
    const sections = await this.buildSections(descriptor, branchId);
    const degraded = sections.some((section) => section.rows.some((row) => row.status === "degraded"));
    await this.audit.record(
      `enterprise.${key}.system.view`,
      key,
      null,
      {
        module: "enterprise",
        page: descriptor.section,
        entity: key,
        entityId: null,
        action: `enterprise.${key}.system.view`,
        branchId,
        reason: context.reason,
        requestId: context.requestId,
        device: context.device,
        timestamp: new Date().toISOString(),
      },
      { userId: context.user.id, ip: context.ip, userAgent: context.device },
      { before: null, after: { sections: sections.length, status: degraded ? "degraded" : "ok" } }
    );
    return {
      key,
      status: degraded ? "degraded" : "ok",
      generatedAt: new Date().toISOString(),
      sections,
    };
  }

  private async buildSections(descriptor: EnterpriseDescriptor, branchId: string | null): Promise<SystemSection[]> {
    switch (descriptor.workflow) {
      case "database":
        return [await this.databaseSection()];
      case "backup":
        return [await this.backupSection()];
      case "health":
        return [await this.healthSection()];
      case "error":
        return [await this.errorSection(branchId)];
      case "security":
        return [await this.securitySection(branchId)];
      case "retention":
        return [await this.retentionSection()];
      case "systemLog":
        return [await this.systemLogSection(branchId)];
      case "device":
      case "desktopApp":
      case "website":
        return [await this.recordSection(descriptor, branchId)];
      default:
        return [{ title: "State", rows: [{ label: "Integration", value: "NONE" }] }];
    }
  }

  private async databaseSection(): Promise<SystemSection> {
    const provider = ["postgresql", "postgres"].includes((process.env.DATABASE_PROVIDER ?? "").trim().toLowerCase())
      ? "postgresql"
      : "sqlite";
    let tableNames: string[] = [];
    try {
      if (provider === "postgresql") {
        const tables = await this.prisma.$queryRaw<Array<{ table_name: string }>>`
          SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`;
        tableNames = tables.map((table) => String(table.table_name)).filter((name) => /^[A-Za-z0-9_]+$/.test(name));
      } else {
        const tables = await this.prisma.$queryRaw<Array<{ name: string }>>`
          SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`;
        tableNames = tables.map((table) => String(table.name)).filter((name) => /^[A-Za-z0-9_]+$/.test(name));
      }
    } catch {
      tableNames = [];
    }

    const counts: Row[] = [];
    for (const table of tableNames) {
      try {
        const result = await this.prisma.$queryRawUnsafe<Array<{ count: number | bigint }>>(
          `SELECT COUNT(*) AS count FROM "${table}"`,
        );
        counts.push({ table, rows: Number(result[0]?.count ?? 0) });
      } catch {
        counts.push({ table, rows: null });
      }
    }

    const migrationsDir = path.resolve(__dirname, "../../../prisma/migrations");
    const migrations = existsSync(migrationsDir)
      ? readdirSync(migrationsDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort()
      : [];
    return {
      title: "Database",
      rows: [
        { label: "Provider", value: provider },
        ...counts,
        ...migrations.map((name) => ({ label: "Migration", name })),
      ],
      metrics: { tables: counts.length, migrations: migrations.length },
    };
  }

  private async backupSection(): Promise<SystemSection> {
    const roots = [
      path.resolve(__dirname, "../../../../restaurant-pos/backups"),
      path.resolve(__dirname, "../../../backups"),
    ];
    const backups = new Map<string, Row>();
    for (const root of roots) {
      if (!existsSync(root)) continue;
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(?:db|sql|zip|gz|bak)$/i.test(entry.name)) continue;
        const stat = statSync(path.join(root, entry.name));
        backups.set(entry.name, {
          name: entry.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    }
    return {
      title: "Backups",
      rows: [...backups.values()].sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt))),
      metrics: { files: backups.size },
    };
  }

  private async healthSection(): Promise<SystemSection> {
    const started = Date.now();
    let status = "ok";
    let detail = "Connectivity check succeeded";
    try {
      await this.prisma.$queryRaw`SELECT 1 AS ok`;
    } catch {
      status = "degraded";
      detail = "Connectivity check failed";
    }
    const memory = process.memoryUsage();
    return {
      title: "Health",
      rows: [
        { label: "Database connectivity", status, detail },
        { label: "Latency", milliseconds: Date.now() - started },
        { label: "Uptime", seconds: Math.round(process.uptime()) },
        { label: "Memory", rssMb: Math.round(memory.rss / 1048576), heapUsedMb: Math.round(memory.heapUsed / 1048576) },
      ],
      metrics: { status, latencyMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()) },
    };
  }

  private async errorSection(branchId: string | null): Promise<SystemSection> {
    const [failedRuns, logs] = await Promise.all([
      this.prisma.workflowRun.findMany({
        where: { status: "FAILED", ...(branchId ? { branchId } : {}) },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      this.prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const errorLogs = logs
      .filter((log) => /(?:error|failed|5\d\d|denied|exception)/i.test(log.action))
      .filter((log) => matchesBranch(eventBranch(log.details), branchId))
      .slice(0, 30);
    return {
      title: "Errors",
      rows: [
        ...failedRuns.map((run) => ({
          source: "WorkflowRun",
          id: run.id,
          branchId: run.branchId,
          status: run.status,
          error: safeText(run.error),
          createdAt: run.createdAt.toISOString(),
        })),
        ...errorLogs.map((log) => ({
          source: "AuditLog",
          id: log.id,
          action: log.action,
          entity: log.entity,
          branchId: eventBranch(log.details),
          detail: safeText(log.details, 200),
          createdAt: log.createdAt.toISOString(),
        })),
      ],
      metrics: { failedRuns: failedRuns.length, errorEvents: errorLogs.length },
    };
  }

  private async securitySection(branchId: string | null): Promise<SystemSection> {
    const [roles, permissions, admins, logs] = await Promise.all([
      this.prisma.role.count(),
      this.prisma.permission.count(),
      this.prisma.user.count({
        where: {
          active: true,
          deletedAt: null,
          role: { name: { in: ["SUPER_ADMIN", "SUPERADMIN", "Super Admin"] } },
        },
      }),
      this.prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const securityLogs = logs
      .filter((log) => /(?:auth|login|logout|denied|forbidden|permission|security)/i.test(log.action))
      .filter((log) => matchesBranch(eventBranch(log.details), branchId))
      .slice(0, 30)
      .map((log) => ({
        id: log.id,
        action: log.action,
        userId: log.userId,
        branchId: eventBranch(log.details),
        createdAt: log.createdAt.toISOString(),
      }));
    return {
      title: "Security",
      rows: [
        { label: "Roles", value: roles },
        { label: "Permissions", value: permissions },
        { label: "Active superadmins", value: admins },
        ...securityLogs,
      ],
      metrics: { roles, permissions, adminUsers: admins, recentEvents: securityLogs.length },
    };
  }

  private async retentionSection(): Promise<SystemSection> {
    const settings = await this.prisma.setting.findMany({
      where: { key: { contains: "retention" } },
      orderBy: { key: "asc" },
    });
    const now = Date.now();
    const thirty = new Date(now - 30 * 86400000);
    const ninety = new Date(now - 90 * 86400000);
    const [auditRecent, auditMiddle, auditOld, recordsRecent, recordsMiddle, recordsOld, archived] = await Promise.all([
      this.prisma.auditLog.count({ where: { createdAt: { gte: thirty } } }),
      this.prisma.auditLog.count({ where: { createdAt: { gte: ninety, lt: thirty } } }),
      this.prisma.auditLog.count({ where: { createdAt: { lt: ninety } } }),
      this.prisma.enterpriseRecord.count({ where: { createdAt: { gte: thirty } } }),
      this.prisma.enterpriseRecord.count({ where: { createdAt: { gte: ninety, lt: thirty } } }),
      this.prisma.enterpriseRecord.count({ where: { createdAt: { lt: ninety } } }),
      this.prisma.enterpriseRecord.count({ where: { deletedAt: { not: null } } }),
    ]);
    return {
      title: "Retention",
      rows: [
        ...settings.map((setting) => ({
          label: "Policy setting",
          key: safeText(setting.key, 120),
          value: safeText(setting.value, 300),
        })),
        { source: "AuditLog", last30Days: auditRecent, days30To90: auditMiddle, olderThan90Days: auditOld },
        { source: "EnterpriseRecord", last30Days: recordsRecent, days30To90: recordsMiddle, olderThan90Days: recordsOld },
        { label: "Archived enterprise records", value: archived },
      ],
      metrics: {
        policySettings: settings.length,
        auditOlderThan90Days: auditOld,
        enterpriseOlderThan90Days: recordsOld,
      },
    };
  }

  private async systemLogSection(branchId: string | null): Promise<SystemSection> {
    const logs = await this.prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    const rows = logs
      .filter((log) => matchesBranch(eventBranch(log.details), branchId))
      .slice(0, 40)
      .map((log) => ({
        id: log.id,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        userId: log.userId,
        branchId: eventBranch(log.details),
        createdAt: log.createdAt.toISOString(),
      }));
    return {
      title: "System logs",
      rows,
      metrics: { events: rows.length },
    };
  }

  private async recordSection(descriptor: EnterpriseDescriptor, branchId: string | null): Promise<SystemSection> {
    const records = await this.prisma.enterpriseRecord.findMany({
      where: {
        key: descriptor.key,
        deletedAt: null,
        ...(branchId ? { branchId } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return {
      title: descriptor.label,
      rows: records.map((record) => ({
        id: record.id,
        name: record.name,
        status: record.status,
        branchId: record.branchId,
        payload: safeText(record.payload, 500),
        updatedAt: record.updatedAt.toISOString(),
      })),
      metrics: { records: records.length },
    };
  }
}
