/** Pure CSV helpers for menu import/export. No framework or database imports. */

export const MENU_CSV_HEADER = [
  "id",
  "category",
  "name",
  "description",
  "price",
  "cost",
  "taxRate",
  "station",
  "available",
  "veg",
  "imageUrl",
  "imageAlt",
  "imageCredit",
] as const;

export interface MenuCsvRow {
  id: string;
  category: string;
  name: string;
  description: string;
  price: number;
  cost: number;
  taxRate: number;
  station: string;
  available: boolean;
  veg: boolean;
  imageUrl: string;
  imageAlt: string;
  imageCredit: string;
}

export class CsvParseError extends Error {
  constructor(message: string, readonly line?: number) {
    super(line === undefined ? message : `${message} (line ${line})`);
    this.name = "CsvParseError";
  }
}

export function parseCsv(input: string): string[][] {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      if (source[index + 1] !== "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      }
    } else {
      field += char;
    }
  }

  if (inQuotes) throw new CsvParseError("Unterminated quoted field");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

function parseBoolean(raw: string): boolean {
  const value = raw.trim().toLowerCase();
  return ["true", "1", "yes", "y"].includes(value);
}

function parseNumber(raw: string, label: string, line: number): number {
  if (raw.trim() === "") return 0;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new CsvParseError(`${label} must be a number`, line);
  return value;
}

export function parseMenuCsv(input: string): MenuCsvRow[] {
  const table = parseCsv(input);
  if (table.length === 0) return [];

  const [headers, ...dataRows] = table;
  const indexes = new Map<string, number>();
  headers.forEach((header, index) => indexes.set(header.trim().toLowerCase(), index));

  for (const required of ["category", "name", "price"] as const) {
    if (!indexes.has(required)) throw new CsvParseError(`Missing required column: ${required}`);
  }

  const read = (cells: string[], key: string): string => {
    const index = indexes.get(key.toLowerCase());
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };

  return dataRows.map((cells, offset) => {
    const line = offset + 2;
    const category = read(cells, "category");
    const name = read(cells, "name");
    if (!category) throw new CsvParseError("category is required", line);
    if (!name) throw new CsvParseError("name is required", line);

    const price = parseNumber(read(cells, "price"), "price", line);
    if (price < 0) throw new CsvParseError("price cannot be negative", line);

    return {
      id: read(cells, "id"),
      category,
      name,
      description: read(cells, "description"),
      price,
      cost: parseNumber(read(cells, "cost"), "cost", line),
      taxRate: parseNumber(read(cells, "taxRate"), "taxRate", line),
      station: read(cells, "station") || "MAIN",
      available: read(cells, "available") === "" ? true : parseBoolean(read(cells, "available")),
      veg: read(cells, "veg") === "" ? true : parseBoolean(read(cells, "veg")),
      imageUrl: read(cells, "imageUrl"),
      imageAlt: read(cells, "imageAlt"),
      imageCredit: read(cells, "imageCredit"),
    };
  });
}

function escapeCsv(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function serializeMenuCsv(rows: readonly MenuCsvRow[]): string {
  const lines = [MENU_CSV_HEADER.map(escapeCsv).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.id,
        row.category,
        row.name,
        row.description,
        row.price,
        row.cost,
        row.taxRate,
        row.station,
        row.available,
        row.veg,
        row.imageUrl,
        row.imageAlt,
        row.imageCredit,
      ]
        .map(escapeCsv)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
