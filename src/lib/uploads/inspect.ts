import "server-only";
import { assertSafeXlsxArchive } from "@/lib/uploads/spreadsheet";

export type UploadKind =
  | "pdf"
  | "png"
  | "jpeg"
  | "gif"
  | "webp"
  | "zip"
  | "ole"
  | "webm"
  | "wav"
  | "mp3"
  | "mp4"
  | "ogg"
  | "json"
  | "text"
  | "unknown";

const TEXT_EXT = new Set([".csv", ".txt", ".json", ".tsv"]);

export function extensionOf(filename: string): string {
  const base = filename.trim().toLowerCase();
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx) : "";
}

export function sniffUpload(buffer: Buffer, filename = ""): UploadKind {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "%PDF") return "pdf";
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (buffer.length >= 6 && (buffer.subarray(0, 6).toString("latin1") === "GIF87a" || buffer.subarray(0, 6).toString("latin1") === "GIF89a")) {
    return "gif";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") {
    return "webp";
  }
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)) {
    return "zip";
  }
  if (buffer.length >= 8 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) return "ole";
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return "webm";
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WAVE") {
    return "wav";
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).toString("latin1") === "ID3") return "mp3";
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return "mp3";
  if (buffer.length >= 8 && buffer.subarray(4, 8).toString("latin1") === "ftyp") return "mp4";
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "OggS") return "ogg";

  const ext = extensionOf(filename);
  const sample = buffer.subarray(0, Math.min(buffer.length, 512)).toString("utf8").replace(/^\uFEFF/, "").trim();
  if (sample.startsWith("{") || sample.startsWith("[")) return "json";
  if (TEXT_EXT.has(ext) || looksLikeText(buffer)) return "text";
  return "unknown";
}

function looksLikeText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
  let weird = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 9 || (byte > 13 && byte < 32)) weird++;
  }
  return weird / sample.length < 0.05;
}

export function mimeForKind(kind: UploadKind, filename: string): string {
  const ext = extensionOf(filename);
  switch (kind) {
    case "pdf":
      return "application/pdf";
    case "png":
      return "image/png";
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "zip":
      if (ext === ".xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      if (ext === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      return "application/zip";
    case "ole":
      if (ext === ".xls") return "application/vnd.ms-excel";
      if (ext === ".doc") return "application/msword";
      return "application/octet-stream";
    case "webm":
      return filename.toLowerCase().includes("video") ? "video/webm" : "audio/webm";
    case "wav":
      return "audio/wav";
    case "mp3":
      return "audio/mpeg";
    case "mp4":
      return ext === ".m4a" ? "audio/mp4" : "video/mp4";
    case "ogg":
      return "audio/ogg";
    case "json":
      return "application/json";
    case "text":
      return ext === ".csv" || ext === ".tsv" ? "text/csv" : "text/plain";
    default:
      return "application/octet-stream";
  }
}

export const DOCUMENT_EXTENSIONS = new Set([
  ".pdf",
  ".xlsx",
  ".xls",
  ".csv",
  ".zip",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".doc",
  ".docx",
  ".txt",
]);

export const TABULAR_EXTENSIONS = new Set([".csv", ".json", ".txt", ".tsv", ".xlsx"]);

export const RECORDING_EXTENSIONS = new Set([".webm", ".wav", ".mp3", ".ogg", ".m4a", ".mp4", ".mpeg"]);

export function assertCompleteUpload(fileSize: number, buffer: Buffer): void {
  if (buffer.length === 0) throw new Error("File is empty");
  if (buffer.length !== fileSize) {
    throw new Error("Uploaded file is incomplete");
  }
}

export function assertDocumentUpload(filename: string, buffer: Buffer): { mimeType: string; kind: UploadKind } {
  if (buffer.length === 0) throw new Error("File is empty");
  const ext = extensionOf(filename);
  if (!DOCUMENT_EXTENSIONS.has(ext)) {
    throw new Error("Unsupported document type. Use PDF, Excel, Word, CSV, ZIP, image, or text.");
  }
  const kind = sniffUpload(buffer, filename);
  const ok =
    (ext === ".pdf" && kind === "pdf") ||
    ((ext === ".jpg" || ext === ".jpeg") && kind === "jpeg") ||
    (ext === ".png" && kind === "png") ||
    (ext === ".gif" && kind === "gif") ||
    (ext === ".webp" && kind === "webp") ||
    ((ext === ".zip" || ext === ".xlsx" || ext === ".docx") && kind === "zip") ||
    ((ext === ".xls" || ext === ".doc") && kind === "ole") ||
    ((ext === ".csv" || ext === ".txt") && (kind === "text" || kind === "json"));
  if (!ok) {
    throw new Error("File contents do not match the declared document type");
  }
  if (ext === ".xlsx") assertSafeXlsxArchive(buffer);
  return { mimeType: mimeForKind(kind, filename), kind };
}

export function assertTabularUpload(filename: string, buffer: Buffer): { mimeType: string; kind: UploadKind } {
  if (buffer.length === 0) throw new Error("File is empty");
  const ext = extensionOf(filename);
  if (!TABULAR_EXTENSIONS.has(ext)) {
    throw new Error("Unsupported import file. Use CSV, JSON, TXT, TSV, or XLSX.");
  }
  const kind = sniffUpload(buffer, filename);
  const ok =
    (ext === ".xlsx" && kind === "zip") ||
    (ext === ".json" && (kind === "json" || kind === "text")) ||
    ((ext === ".csv" || ext === ".txt" || ext === ".tsv") && (kind === "text" || kind === "json"));
  if (!ok) {
    throw new Error("File contents do not match the declared import type");
  }
  if (ext === ".xlsx") assertSafeXlsxArchive(buffer);
  return { mimeType: mimeForKind(kind, filename), kind };
}

export function assertRecordingUpload(filename: string, buffer: Buffer, declaredType: string): { mimeType: string; kind: UploadKind } {
  if (buffer.length === 0) throw new Error("Recording file is empty");
  const ext = extensionOf(filename) || ".webm";
  if (!RECORDING_EXTENSIONS.has(ext) && ext !== "") {
    throw new Error("Unsupported recording type. Use WebM, WAV, MP3, OGG, M4A, or MP4.");
  }
  const kind = sniffUpload(buffer, filename);
  if (!["webm", "wav", "mp3", "mp4", "ogg"].includes(kind)) {
    throw new Error("File contents are not a supported audio or video recording");
  }
  let mimeType = mimeForKind(kind, filename);
  if (kind === "webm") mimeType = declaredType === "video" ? "video/webm" : "audio/webm";
  if (kind === "mp4") mimeType = declaredType === "video" ? "video/mp4" : "audio/mp4";
  return { mimeType, kind };
}

export function contentDisposition(filename: string, inline = true): string {
  const fallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "") || "file";
  const encoded = encodeURIComponent(filename).replace(/['()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
