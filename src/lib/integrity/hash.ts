import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) out[k] = sortValue(v);
    return out;
  }
  return value;
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function integrityEnvelope<T>(payload: T): { payload: T; sha256: string; sealedAt: string } {
  const sha256 = sha256Hex(canonicalJson(payload));
  return { payload, sha256, sealedAt: new Date().toISOString() };
}

export function verifyEnvelope(envelope: { payload: unknown; sha256: string }): boolean {
  return sha256Hex(canonicalJson(envelope.payload)) === envelope.sha256;
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function safeNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^\d.\-]/g, "");
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
