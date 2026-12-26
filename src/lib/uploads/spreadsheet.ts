import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import Papa from "papaparse";

export type SpreadsheetRow = Record<string, unknown>;

// Keep zip-bomb bounds high enough for ordinary Excel workbooks.
// Document uploads may be 25 MB and imports 10 MB; XML commonly expands several times.
const MAX_XLSX_ENTRIES = 2000;
const MAX_XLSX_UNCOMPRESSED = 256 * 1024 * 1024;
const MAX_XLSX_RATIO = 1000;
const MAX_XLSX_COLUMNS = 16384;
const MAX_XLSX_ROWS = 1_048_576;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const UNSAFE_XML_ID = /\bid\s*=\s*(?:["'](?:__proto__|prototype|constructor)["']|(?:__proto__|prototype|constructor)\b)/i;
const COL_TAG = /<col\b([^>]*)\/?>/gi;
const COL_MIN = /\bmin\s*=\s*["']?(\d+)/i;
const COL_MAX = /\bmax\s*=\s*["']?(\d+)/i;
const ROW_TAG = /<row\b/gi;

export function assertSafeXlsxArchive(buffer: Buffer): void {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error("Excel file is not a valid XLSX archive");
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (entryCount === 0 || entryCount > MAX_XLSX_ENTRIES) {
    throw new Error("Excel file has an unsupported number of internal files");
  }
  if (centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error("Excel file uses an unsupported ZIP64 layout");
  }
  const centralEnd = centralOffset + centralSize;
  if (centralEnd > buffer.length) {
    throw new Error("Excel file is truncated or corrupt");
  }

  let offset = centralOffset;
  let actualCount = 0;
  let uncompressedTotal = 0;
  while (offset < centralEnd) {
    if (offset + 46 > centralEnd || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("Excel file is truncated or corrupt");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressed = buffer.readUInt32LE(offset + 20);
    const uncompressed = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const recordEnd = offset + 46 + nameLen + extraLen + commentLen;
    if (recordEnd > centralEnd) throw new Error("Excel file is truncated or corrupt");
    if (flags & 0x1) throw new Error("Encrypted Excel files are not supported");
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("Excel file uses an unsupported ZIP64 layout");
    }
    actualCount += 1;
    if (actualCount > MAX_XLSX_ENTRIES) {
      throw new Error("Excel file has an unsupported number of internal files");
    }
    const inflated = inflateXlsxEntry(buffer, localOffset, method, compressed, MAX_XLSX_UNCOMPRESSED - uncompressedTotal);
    uncompressedTotal += inflated.uncompressed;
    if (uncompressedTotal > MAX_XLSX_UNCOMPRESSED) {
      throw new Error("Excel file expands beyond the allowed size");
    }
    if (inflated.compressed > 0 && inflated.uncompressed / inflated.compressed > MAX_XLSX_RATIO) {
      throw new Error("Excel file compression ratio is too high");
    }
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");
    if (name.toLowerCase().endsWith(".xml")) assertSafeXlsxXml(inflated.data);
    offset = recordEnd;
  }
  if (actualCount !== entryCount || offset !== centralEnd) {
    throw new Error("Excel file is truncated or corrupt");
  }
}

function inflateXlsxEntry(
  buffer: Buffer,
  localOffset: number,
  method: number,
  compressed: number,
  remaining: number,
): { uncompressed: number; compressed: number; data: Buffer } {
  if (remaining < 0) throw new Error("Excel file expands beyond the allowed size");
  if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
    throw new Error("Excel file is truncated or corrupt");
  }
  const localMethod = buffer.readUInt16LE(localOffset + 8);
  if (localMethod !== method) throw new Error("Excel file is truncated or corrupt");
  const nameLen = buffer.readUInt16LE(localOffset + 26);
  const extraLen = buffer.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + compressed;
  if (dataEnd > buffer.length) throw new Error("Excel file is truncated or corrupt");
  const payload = buffer.subarray(dataStart, dataEnd);
  if (method === 0) {
    if (payload.length > remaining) throw new Error("Excel file expands beyond the allowed size");
    return { uncompressed: payload.length, compressed: payload.length, data: payload };
  }
  if (method !== 8) throw new Error("Excel file uses an unsupported compression method");
  try {
    // `info` reports how many compressed bytes the deflate stream actually consumed.
    // Declared ZIP sizes can be padded, and inflateRawSync ignores trailing bytes.
    const inflated = inflateRawSync(payload, {
      maxOutputLength: Math.max(remaining, 1),
      info: true,
    }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    if (inflated.buffer.length > remaining) throw new Error("Excel file expands beyond the allowed size");
    const consumed = inflated.engine.bytesWritten;
    if (consumed <= 0 || consumed !== payload.length) {
      throw new Error("Excel file is truncated or corrupt");
    }
    return { uncompressed: inflated.buffer.length, compressed: consumed, data: inflated.buffer };
  } catch (err) {
    if (err instanceof Error && (
      err.message === "Excel file expands beyond the allowed size" ||
      err.message === "Excel file is truncated or corrupt"
    )) throw err;
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ERR_BUFFER_TOO_LARGE") {
      throw new Error("Excel file expands beyond the allowed size");
    }
    throw new Error("Excel file is truncated or corrupt");
  }
}

function assertSafeXlsxXml(xml: Buffer): void {
  const text = xml.toString("utf8");
  if (UNSAFE_XML_ID.test(text)) {
    throw new Error("Excel file contains unsupported markup");
  }
  let spannedColumns = 0;
  for (const match of text.matchAll(COL_TAG)) {
    const attrs = match[1] ?? "";
    const min = Number(COL_MIN.exec(attrs)?.[1] ?? 0);
    const max = Number(COL_MAX.exec(attrs)?.[1] ?? 0);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 0) {
      throw new Error("Excel file contains unsupported markup");
    }
    if (min > MAX_XLSX_COLUMNS || max > MAX_XLSX_COLUMNS || (min > 0 && max > 0 && max < min)) {
      throw new Error("Excel file contains unsupported markup");
    }
    if (min > 0 && max >= min) spannedColumns += max - min + 1;
    if (spannedColumns > MAX_XLSX_COLUMNS) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  const rows = text.match(ROW_TAG);
  if (rows && rows.length > MAX_XLSX_ROWS) {
    throw new Error("Excel file contains unsupported markup");
  }
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const min = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function safeHeader(header: string): string | null {
  const trimmed = header.trim();
  if (!trimmed || UNSAFE_KEYS.has(trimmed)) return null;
  return trimmed;
}

function sanitizeRow(row: unknown): SpreadsheetRow {
  if (!row || typeof row !== "object" || Array.isArray(row)) return {};
  const out: SpreadsheetRow = {};
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    const header = safeHeader(key);
    if (header) out[header] = value;
  }
  return out;
}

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
  assertSafeXlsxArchive(buffer);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets.find((ws) => ws.rowCount > 0) ?? workbook.worksheets[0];
  if (!sheet) return [];

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col - 1] = safeHeader(String(cell.text ?? cell.value ?? "")) ?? "";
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
  if (Array.isArray(json)) return json.map((row) => sanitizeRow(row));
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.rows)) return obj.rows.map((row) => sanitizeRow(row));
    if (Array.isArray(obj.customers)) return obj.customers.map((row) => sanitizeRow(row));
    if (Array.isArray(obj.data)) return obj.data.map((row) => sanitizeRow(row));
    if (Array.isArray(obj.records)) return obj.records.map((row) => sanitizeRow(row));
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
  return (result.data ?? []).map((row) => sanitizeRow(row)).filter((row) => Object.values(row).some((v) => String(v ?? "").trim() !== ""));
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
  return [headers.map(escape).join(","), ...rows.map((row) => headers.map((header) => escape(row[header])).join(","))].join("\n");
}
