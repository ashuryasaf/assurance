import "server-only";
import { isValidIsraeliId, normaliseIsraeliId } from "@/lib/identity/israeli-id";

const BASE_URL = process.env.MISLAKA_API_BASE || "https://mislaka-api.co.il/api";

export function isMislakaConfigured(): boolean {
  return Boolean(process.env.MISLAKA_API_TOKEN);
}

export async function requestMislaka9100(input: {
  idNumber: string;
  firstName: string;
  lastName: string;
  signedDate: string;
  city: string;
  address: string;
  houseNumber: string;
}): Promise<{ transactionId: string; raw: unknown }> {
  const token = process.env.MISLAKA_API_TOKEN;
  if (!token) {
    throw new Error("MISLAKA_API_TOKEN is not configured");
  }
  const idNumber = normaliseIsraeliId(input.idNumber);
  if (!idNumber || !isValidIsraeliId(idNumber)) {
    throw new Error("Invalid Israeli ID number");
  }

  const res = await fetch(`${BASE_URL}/transaction`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      token,
    },
    body: JSON.stringify({
      type: "9100",
      first_name: input.firstName,
      last_name: input.lastName,
      person_id_number: idNumber,
      signed_date: input.signedDate,
      city_name: input.city,
      address: input.address,
      house_number: input.houseNumber,
    }),
  });
  const raw = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Mislaka request failed (${res.status})`);
  }
  const transactionId = String((raw as { transactionId?: string }).transactionId ?? "");
  if (!transactionId) throw new Error("Mislaka response missing transactionId");
  return { transactionId, raw };
}

export async function fetchMislakaTransaction(transactionId: string): Promise<unknown> {
  const token = process.env.MISLAKA_API_TOKEN;
  if (!token) throw new Error("MISLAKA_API_TOKEN is not configured");
  const res = await fetch(`${BASE_URL}/transaction/${encodeURIComponent(transactionId)}`, {
    headers: { Accept: "application/json", token },
  });
  const raw = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mislaka status failed (${res.status})`);
  return raw;
}
