import ExcelJS from "exceljs";
import Papa from "papaparse";

export type SpreadsheetRow = Record<string, unknown>;

export async function parseSpreadsheetRows(buffer: Buffer, filename: string): Promise<SpreadsheetRow[]> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    return parseXlsx(buffer);
  }
  if (lower.endsWith(".json")) {
    return parseJsonRows(buffer);
  }
  return parseDelimited(buffer, lower.endsWith(".tsv") ? "\t" : undefined);
}

async function parseXlsx(buffer: Buffer): Promise<SpreadsheetRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets.find((ws) => ws.rowCount > 0) ?? workbook.worksheets[0];
  if (!sheet) return [];

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col - 1] = String(cell.text ?? cell.value ?? "").trim();
  });
  if (headers.every((h) => !h)) {
    throw new Error("Excel sheet is missing a header row");
  }

  const rows: SpreadsheetRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const out: SpreadsheetRow = {};
    let hasValue = false;
    headers.forEach((header, index) => {
      if (!header) return;
      const cell = row.getCell(index + 1);
      const value = cellToValue(cell);
      out[header] = value;
      if (String(value ?? "").trim() !== "") hasValue = true;
    });
    if (hasValue) rows.push(out);
  });
  return rows;
}

function cellToValue(cell: ExcelJS.Cell): unknown {
  const value = cell.value;
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return value.result ?? "";
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("");
    }
    if ("hyperlink" in value && "text" in value) return value.text;
  }
  return cell.text ?? String(value);
}

function parseJsonRows(buffer: Buffer): SpreadsheetRow[] {
  const text = stripBOM(buffer.toString("utf8"));
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON: ${(err as Error).message}`);
  }
  if (Array.isArray(json)) return json as SpreadsheetRow[];
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.rows)) return obj.rows as SpreadsheetRow[];
    if (Array.isArray(obj.customers)) return obj.customers as SpreadsheetRow[];
    if (Array.isArray(obj.data)) return obj.data as SpreadsheetRow[];
    if (Array.isArray(obj.records)) return obj.records as SpreadsheetRow[];
  }
  throw new Error('JSON must be an array of objects, or an object with a "rows"/"customers"/"data" array.');
}

function parseDelimited(buffer: Buffer, delimiter?: string): SpreadsheetRow[] {
  const text = stripBOM(buffer.toString("utf8"));
  const result = Papa.parse<SpreadsheetRow>(text, {
    header: true,
    skipEmptyLines: "greedy",
    delimiter,
    transformHeader: (h: string) => h.trim(),
  });
  if (result.errors && result.errors.length > 0) {
    const firstFatal = result.errors.find((e) => e.type === "Delimiter" || e.type === "FieldMismatch");
    if (firstFatal) throw new Error(`CSV parse error: ${firstFatal.message}`);
  }
  return (result.data ?? []).filter((row) => row && Object.values(row).some((v) => String(v ?? "").trim() !== ""));
}

function stripBOM(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

export function rowsToCsv(rows: SpreadsheetRow[]): string {
  if (rows.length === 0) return "";
  const headers = Array.from(rows.reduce((set, row) => {
    Object.keys(row).forEach((key) => set.add(key));
    return set;
  }, new Set<string>()));
  const escape = (value: unknown) => {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((header) => escape(row[header])).join(","))].join("\n");
}
