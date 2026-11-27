import { describe, expect, it } from "vitest";
import { CsvParseError, MENU_CSV_HEADER, parseCsv, parseMenuCsv, serializeMenuCsv } from "./csv";

describe("menu CSV helpers", () => {
  it("parses quoted commas, escaped quotes and CRLF line endings", () => {
    const rows = parseCsv('id,name\r\n1,"Dosa, plain"\r\n2,"Say ""Hello"""\r\n');
    expect(rows).toEqual([
      ["id", "name"],
      ["1", "Dosa, plain"],
      ["2", 'Say "Hello"'],
    ]);
  });

  it("maps menu rows with defaults and booleans", () => {
    const rows = parseMenuCsv(
      `${MENU_CSV_HEADER.join(",")}\n,category,Idli,Soft,5,0,5,MAIN,yes,true,https://img/idli.png,Alt text,Chef\n`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      category: "category",
      name: "Idli",
      price: 5,
      taxRate: 5,
      station: "MAIN",
      available: true,
      veg: true,
      imageAlt: "Alt text",
      imageCredit: "Chef",
    });
  });

  it("round-trips serialized rows", () => {
    const row = {
      id: "item-1",
      category: "Breakfast",
      name: 'Masala "Dosa", crisp',
      description: "With chutney\nand sambar",
      price: 120.5,
      cost: 40,
      taxRate: 5,
      station: "GRILL",
      available: false,
      veg: true,
      imageUrl: "https://img/dosa.png",
      imageAlt: "Crisp dosa",
      imageCredit: "Studio",
    };
    const rows = parseMenuCsv(serializeMenuCsv([row]));
    expect(rows[0]).toEqual(row);
  });

  it("reports malformed input", () => {
    expect(() => parseCsv('"unterminated')).toThrow(CsvParseError);
    expect(() => parseMenuCsv("category,name,price\nMain,Idli,not-a-number\n")).toThrow(/price must be a number/);
    expect(() => parseMenuCsv("name\nIdli\n")).toThrow(/Missing required column: category/);
  });
});
