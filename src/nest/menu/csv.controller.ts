import { BadRequestException, Body, Controller, Get, Header, Inject, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { CsvParseError, MenuCsvRow, parseMenuCsv, serializeMenuCsv } from "./csv";

interface CsvImportBody {
  csv?: unknown;
  dryRun?: unknown;
}

interface PreparedRow {
  row: MenuCsvRow;
  categoryId: string;
  existingId?: string;
}

@ApiTags("menu-csv")
@ApiBearerAuth()
@Controller("menu-csv")
export class MenuCsvController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get("export")
  @ApiOperation({ summary: "Export the menu as CSV" })
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="menu-items.csv"')
  @Permissions(PERMISSIONS.menu.view)
  async export(): Promise<string> {
    const items = await this.prisma.menuItem.findMany({
      where: { deletedAt: null },
      include: { category: true },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
    });

    return serializeMenuCsv(
      items.map((item) => ({
        id: item.id,
        category: item.category.name,
        name: item.name,
        description: item.description ?? "",
        price: Number(item.price),
        cost: Number(item.cost),
        taxRate: Number(item.taxRate),
        station: item.station,
        available: item.available,
        veg: item.isVeg,
        imageUrl: item.imageUrl ?? "",
        imageAlt: item.imageAlt ?? "",
        imageCredit: item.imageCredit ?? "",
      })),
    );
  }

  @Post("import")
  @ApiOperation({ summary: "Import menu items from CSV" })
  @Permissions(PERMISSIONS.menu.manage)
  async import(@Body() body: CsvImportBody): Promise<{ dryRun: boolean; total: number; created: number; updated: number }> {
    if (typeof body?.csv !== "string") {
      throw new BadRequestException("api.errors.csvRequired");
    }

    let rows: MenuCsvRow[];
    try {
      rows = parseMenuCsv(body.csv);
    } catch (error) {
      if (error instanceof CsvParseError) throw new BadRequestException("api.errors.csvInvalid");
      throw error;
    }

    const prepared: PreparedRow[] = [];
    const errors: string[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const category = await this.prisma.menuCategory.findFirst({
        where: { name: row.category, deletedAt: null },
        select: { id: true },
        orderBy: { sortOrder: "asc" },
      });
      if (!category) {
        errors.push(`Row ${index + 2}: unknown category "${row.category}"`);
        continue;
      }

      const existing = row.id
        ? await this.prisma.menuItem.findFirst({
            where: { id: row.id, deletedAt: null },
            select: { id: true },
          })
        : await this.prisma.menuItem.findFirst({
            where: { name: row.name, categoryId: category.id, deletedAt: null },
            select: { id: true },
          });

      prepared.push({ row, categoryId: category.id, existingId: existing?.id });
    }

    if (errors.length > 0) throw new BadRequestException({ message: "api.errors.csvImportFailed", errors });

    let created = 0;
    let updated = 0;
    const dryRun = body.dryRun === true;
    if (dryRun) {
      created = prepared.filter((entry) => !entry.existingId).length;
      updated = prepared.length - created;
    } else {
      await this.prisma.$transaction(async (tx) => {
        for (const entry of prepared) {
          const data = {
            categoryId: entry.categoryId,
            name: entry.row.name,
            description: entry.row.description || null,
            price: entry.row.price,
            cost: entry.row.cost,
            taxRate: entry.row.taxRate,
            station: entry.row.station,
            available: entry.row.available,
            isVeg: entry.row.veg,
            imageUrl: entry.row.imageUrl || null,
            imageAlt: entry.row.imageAlt || null,
            imageCredit: entry.row.imageCredit || null,
          };
          if (entry.existingId) {
            await tx.menuItem.update({ where: { id: entry.existingId }, data });
            updated += 1;
          } else {
            await tx.menuItem.create({ data });
            created += 1;
          }
        }
      });
    }

    return { dryRun, total: rows.length, created, updated };
  }
}
