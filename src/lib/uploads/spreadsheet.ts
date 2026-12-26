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
// ExcelJS materializes every cell in merge, validation, formula, and defined-name ranges.
const MAX_XLSX_EXPANDED_CELLS = 1_048_576;
// ExcelJS stores worksheets in a sparse array indexed by parseInt(sheetId).
const MAX_XLSX_SHEET_ID = 10_000;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const RANGE_ATTRS = new Set(["ref", "sqref"]);
const XML_ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const XML_ENTITY = /&(#x[0-9a-fA-F]+|#\d+|quot|apos|lt|gt|amp);/g;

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
  let expandedTotal = 0;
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
    if (looksLikeXml(name, inflated.data)) {
      expandedTotal += assertSafeXlsxXml(inflated.data);
      if (expandedTotal > MAX_XLSX_EXPANDED_CELLS) {
        throw new Error("Excel file contains unsupported markup");
      }
    }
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

function looksLikeXml(name: string, data: Buffer): boolean {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xml") || lower.endsWith(".rels") || lower.endsWith(".vml")) return true;
  const head = data.subarray(0, 128).toString("utf8").replace(/^\uFEFF/, "").trimStart();
  return head.startsWith("<");
}

function decodeXmlEntities(value: string): string {
  return value.replace(XML_ENTITY, (all, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return all;
      try {
        return String.fromCodePoint(code);
      } catch {
        return all;
      }
    }
    switch (body) {
      case "quot": return "\"";
      case "apos": return "'";
      case "lt": return "<";
      case "gt": return ">";
      case "amp": return "&";
      default: return all;
    }
  });
}

function xmlAttributes(attrs: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const match of attrs.matchAll(XML_ATTR)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    out[name] = decodeXmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return out;
}

function isUnsafeKey(value: string | undefined): boolean {
  return Boolean(value && UNSAFE_KEYS.has(value.trim().toLowerCase()));
}

function columnLettersToIndex(letters: string): number {
  let col = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) {
      throw new Error("Excel file contains unsupported markup");
    }
    col = col * 26 + (code - 64);
    if (col > MAX_XLSX_COLUMNS) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  if (col < 1) throw new Error("Excel file contains unsupported markup");
  return col;
}

type RangeEndpoint = { col: number | null; row: number | null };

function parseRowNumber(value: string): number {
  const row = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(row) || row < 1 || row > MAX_XLSX_ROWS) {
    throw new Error("Excel file contains unsupported markup");
  }
  return row;
}

function parseRangeEndpoint(token: string): RangeEndpoint {
  const trimmed = token.trim();
  const cell = /^\$?([A-Za-z]{1,3})\$?([0-9]+)$/.exec(trimmed);
  if (cell) {
    return { col: columnLettersToIndex(cell[1]), row: parseRowNumber(cell[2]) };
  }
  const column = /^\$?([A-Za-z]{1,3})$/.exec(trimmed);
  if (column) return { col: columnLettersToIndex(column[1]), row: null };
  const row = /^\$?([0-9]+)$/.exec(trimmed);
  if (row) return { col: null, row: parseRowNumber(row[1]) };
  throw new Error("Excel file contains unsupported markup");
}

function rangeSpan(start: RangeEndpoint, end: RangeEndpoint): number {
  const startCol = start.col;
  const endCol = end.col;
  const startRow = start.row;
  const endRow = end.row;
  let rows: number;
  let cols: number;
  if (startCol != null && startRow != null && endCol != null && endRow != null) {
    rows = Math.abs(endRow - startRow) + 1;
    cols = Math.abs(endCol - startCol) + 1;
  } else if (startCol != null && startRow == null && endCol != null && endRow == null) {
    // ExcelJS Range collapses whole-column refs instead of walking every row.
    rows = 1;
    cols = Math.abs(endCol - startCol) + 1;
  } else if (startCol == null && startRow != null && endCol == null && endRow != null) {
    // ExcelJS Range walks whole-row refs across the first column only.
    rows = Math.abs(endRow - startRow) + 1;
    cols = 1;
  } else {
    throw new Error("Excel file contains unsupported markup");
  }
  const cells = rows * cols;
  if (!Number.isSafeInteger(cells) || cells > MAX_XLSX_EXPANDED_CELLS) {
    throw new Error("Excel file contains unsupported markup");
  }
  return cells;
}

function assertRangeSyntax(value: string): void {
  const { sheetName, ref } = splitSheetRef(value);
  if (isUnsafeKey(sheetName)) {
    throw new Error("Excel file contains unsupported markup");
  }
  const token = ref.replace(/\$/g, "").trim();
  if (!token || token.startsWith("#")) return;
  const parts = token.split(":");
  if (parts.length > 2) throw new Error("Excel file contains unsupported markup");
  const start = parseRangeEndpoint(parts[0] ?? "");
  const end = parts.length === 2 ? parseRangeEndpoint(parts[1] ?? "") : start;
  if (parts.length === 1) {
    if (start.col == null || start.row == null) {
      throw new Error("Excel file contains unsupported markup");
    }
    return;
  }
  const bothCells = start.col != null && start.row != null && end.col != null && end.row != null;
  const bothCols = start.col != null && start.row == null && end.col != null && end.row == null;
  const bothRows = start.col == null && start.row != null && end.col == null && end.row != null;
  if (!bothCells && !bothCols && !bothRows) {
    throw new Error("Excel file contains unsupported markup");
  }
}

function unquoteSheetName(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function splitSheetRef(value: string): { sheetName?: string; ref: string } {
  const decoded = decodeXmlEntities(value).trim();
  if (!decoded) return { ref: "" };
  if (decoded.startsWith("'")) {
    let index = 1;
    while (index < decoded.length) {
      if (decoded[index] === "'" && decoded[index + 1] === "'") {
        index += 2;
        continue;
      }
      if (decoded[index] === "'") break;
      index += 1;
    }
    if (decoded[index] === "'" && decoded[index + 1] === "!") {
      return {
        sheetName: unquoteSheetName(decoded.slice(0, index + 1)),
        ref: decoded.slice(index + 2),
      };
    }
  }
  const bang = decoded.lastIndexOf("!");
  if (bang >= 0) {
    return {
      sheetName: unquoteSheetName(decoded.slice(0, bang)),
      ref: decoded.slice(bang + 1),
    };
  }
  return { ref: decoded };
}

function rangeCellCount(value: string): number {
  const { sheetName, ref } = splitSheetRef(value);
  if (isUnsafeKey(sheetName)) {
    throw new Error("Excel file contains unsupported markup");
  }
  const token = ref.replace(/\$/g, "").trim();
  if (!token || token.startsWith("#")) return 0;
  const parts = token.split(":");
  if (parts.length > 2) throw new Error("Excel file contains unsupported markup");
  const start = parseRangeEndpoint(parts[0] ?? "");
  if (parts.length === 1) {
    if (start.col == null || start.row == null) {
      throw new Error("Excel file contains unsupported markup");
    }
    return 1;
  }
  return rangeSpan(start, parseRangeEndpoint(parts[1] ?? ""));
}

function rangeListCellCount(value: string): number {
  let cells = 0;
  for (const part of decodeXmlEntities(value).split(/[\s,]+/)) {
    if (!part) continue;
    cells += rangeCellCount(part);
    if (cells > MAX_XLSX_EXPANDED_CELLS) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  return cells;
}

function assertRangeListBounds(value: string): void {
  for (const part of decodeXmlEntities(value).split(/[\s,]+/)) {
    if (!part) continue;
    assertRangeSyntax(part);
  }
}

function definedNameCellCount(formula: string): number {
  const text = decodeXmlEntities(formula);
  let cells = 0;
  const refs = text.match(/(?:(?:'(?:[^']|'')+'|[^'!,\s()]+)!)?(?:\$?[A-Za-z]{1,3}\$?[0-9]+(?::\$?[A-Za-z]{1,3}\$?[0-9]+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?[1-9][0-9]*:\$?[1-9][0-9]*|\$[A-Za-z]{1,3}\$[0-9]+)/g) ?? [];
  for (const ref of refs) {
    cells += rangeCellCount(ref);
    if (cells > MAX_XLSX_EXPANDED_CELLS) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  const sheetNames = text.match(/(?:'(?:[^']|'')+'|[^'!,\s()]*)!/g) ?? [];
  for (const sheet of sheetNames) {
    if (isUnsafeKey(unquoteSheetName(sheet.slice(0, -1)))) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  return cells;
}

function boundedRowIndex(value: string | undefined): void {
  if (value == null || value === "") return;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_XLSX_ROWS) {
    throw new Error("Excel file contains unsupported markup");
  }
}

function excelColumnIndex(value: string | undefined): number {
  // ExcelJS reads col min/max with parseInt(..., 10), so "+30000" and " 30000" expand.
  // A digit string long enough to become Infinity must be rejected, not treated as absent.
  if (value == null || value === "") return 0;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    if (Number.isNaN(parsed)) return 0;
    throw new Error("Excel file contains unsupported markup");
  }
  if (!Number.isSafeInteger(parsed)) {
    throw new Error("Excel file contains unsupported markup");
  }
  return parsed;
}

function xmlInnerText(text: string, start: number, tagName: string): { text: string; closed: boolean } {
  const close = localXmlName(tagName);
  let index = start;
  let depth = 1;
  let out = "";
  while (index < text.length && depth > 0) {
    const lt = text.indexOf("<", index);
    if (lt < 0) {
      out += decodeXmlEntities(text.slice(index));
      break;
    }
    out += decodeXmlEntities(text.slice(index, lt));
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      index = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      if (end < 0) {
        out += text.slice(lt + 9);
        break;
      }
      out += text.slice(lt + 9, end);
      index = end + 3;
      continue;
    }
    const tagEnd = findTagEnd(text, lt + 1);
    if (tagEnd < 0) break;
    const raw = text.slice(lt + 1, tagEnd);
    const nameMatch = /^\/?([A-Za-z_][\w:.-]*)/.exec(raw);
    if (nameMatch && raw[0] !== "!" && raw[0] !== "?") {
      const local = localXmlName(nameMatch[1]);
      if (raw.startsWith("/")) {
        if (local === close) depth -= 1;
      } else if (!/\/\s*$/.test(raw) && local === close) {
        depth += 1;
      }
    }
    index = tagEnd + 1;
  }
  return { text: out, closed: depth === 0 };
}

function* xmlTags(text: string): Generator<{ name: string; attrs: string; text: string; contentStart: number; selfClosing: boolean }> {
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf("<", index);
    if (start < 0) return;
    if (text.startsWith("<!--", start)) {
      const end = text.indexOf("-->", start + 4);
      index = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", start)) {
      const end = text.indexOf("]]>", start + 9);
      index = end < 0 ? text.length : end + 3;
      continue;
    }
    const next = text[start + 1];
    if (next === "/" || next === "!" || next === "?") {
      const end = findTagEnd(text, start + 1);
      index = end < 0 ? text.length : end + 1;
      continue;
    }
    const end = findTagEnd(text, start + 1);
    if (end < 0) return;
    const raw = text.slice(start + 1, end);
    const selfClosing = /\/\s*$/.test(raw);
    const nameMatch = /^([A-Za-z_][\w:.-]*)\b([\s\S]*)$/.exec(raw.replace(/\/\s*$/, ""));
    if (nameMatch) {
      const nextLt = text.indexOf("<", end + 1);
      const inner = selfClosing ? "" : text.slice(end + 1, nextLt < 0 ? text.length : nextLt);
      yield { name: nameMatch[1], attrs: nameMatch[2] ?? "", text: inner, contentStart: end + 1, selfClosing };
    }
    index = end + 1;
  }
}

function findTagEnd(text: string, start: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">") return i;
  }
  return -1;
}

function localXmlName(tag: string): string {
  const colon = tag.lastIndexOf(":");
  return (colon >= 0 ? tag.slice(colon + 1) : tag).toLowerCase();
}

function assertSafeXlsxXml(xml: Buffer): number {
  const text = xml.toString("utf8");
  let spannedColumns = 0;
  let rowCount = 0;
  let expandedCells = 0;
  for (const match of xmlTags(text)) {
    const tag = localXmlName(match.name);
    const attrs = xmlAttributes(match.attrs);
    if (isUnsafeKey(attrs.id) || isUnsafeKey(attrs.name) || isUnsafeKey(attrs.displayname)) {
      throw new Error("Excel file contains unsupported markup");
    }
    if (tag === "sheet" && attrs.sheetid != null && attrs.sheetid !== "") {
      const sheetId = excelColumnIndex(attrs.sheetid);
      if (sheetId < 1 || sheetId > MAX_XLSX_SHEET_ID) {
        throw new Error("Excel file contains unsupported markup");
      }
    }
    if (tag === "col") {
      const min = excelColumnIndex(attrs.min);
      const max = excelColumnIndex(attrs.max);
      if (min < 0 || max < 0 || min > MAX_XLSX_COLUMNS || max > MAX_XLSX_COLUMNS || (min > 0 && max > 0 && max < min)) {
        throw new Error("Excel file contains unsupported markup");
      }
      if (min > 0 && max >= min) spannedColumns += max - min + 1;
      if (spannedColumns > MAX_XLSX_COLUMNS) {
        throw new Error("Excel file contains unsupported markup");
      }
    }
    if (tag === "row") {
      rowCount += 1;
      if (rowCount > MAX_XLSX_ROWS) {
        throw new Error("Excel file contains unsupported markup");
      }
      boundedRowIndex(attrs.r);
      if (attrs.spans) {
        for (const span of attrs.spans.split(":")) {
          const col = excelColumnIndex(span);
          if (col < 0 || col > MAX_XLSX_COLUMNS) {
            throw new Error("Excel file contains unsupported markup");
          }
        }
      }
    }
    if (tag === "c" && attrs.r) {
      rangeCellCount(attrs.r);
    }
    if ((tag === "mergecell" || tag === "datavalidation" || tag === "f") && (attrs.ref || attrs.sqref)) {
      expandedCells += rangeListCellCount(attrs.ref ?? attrs.sqref ?? "");
    } else {
      for (const attr of RANGE_ATTRS) {
        if (attrs[attr]) assertRangeListBounds(attrs[attr]);
      }
    }
    if (tag === "definedname") {
      let formula = "";
      if (!match.selfClosing) {
        const extracted = xmlInnerText(text, match.contentStart, match.name);
        if (!extracted.closed) {
          throw new Error("Excel file contains unsupported markup");
        }
        formula = extracted.text;
      }
      expandedCells += definedNameCellCount(formula);
    }
    if (expandedCells > MAX_XLSX_EXPANDED_CELLS) {
      throw new Error("Excel file contains unsupported markup");
    }
  }
  return expandedCells;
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
