/** Israeli Teudat Zehut checksum (Luhn variant used by Misrad HaPnim). */

export function digitsOnly(value: string | null | undefined): string {
  return String(value ?? "").replace(/[^\d]/g, "");
}

export function normaliseIsraeliId(value: string | null | undefined): string | undefined {
  const digits = digitsOnly(value);
  if (!digits) return undefined;
  if (digits.length > 9) return undefined;
  return digits.padStart(9, "0");
}

/** Accept only 8- or 9-digit values so short internal customer IDs are not padded into an Israeli ID. */
export function asIsraeliId(value: string | null | undefined): string | undefined {
  const digits = digitsOnly(value);
  if (digits.length !== 8 && digits.length !== 9) return undefined;
  const id = digits.padStart(9, "0");
  return isValidIsraeliId(id) ? id : undefined;
}

export function isValidIsraeliId(value: string | null | undefined): boolean {
  const id = normaliseIsraeliId(value);
  if (!id || id.length !== 9) return false;
  let total = 0;
  for (let i = 0; i < 9; i++) {
    let weighted = Number(id[i]) * (i % 2 === 0 ? 1 : 2);
    if (weighted > 9) weighted -= 9;
    total += weighted;
  }
  return total % 10 === 0;
}

export function requireIsraeliId(value: string | null | undefined): string {
  const id = normaliseIsraeliId(value);
  if (!id || !isValidIsraeliId(id)) {
    throw new Error("Invalid Israeli ID number");
  }
  return id;
}
