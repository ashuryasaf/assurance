import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

export const BCRYPT_ROUNDS = 12;
export const PASSWORD_MIN_LENGTH = 12;

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password123!",
  "demo1234!",
  "demo1234",
  "assurance",
  "assurance123",
  "qwerty123456",
  "admin123456",
  "changeme123!",
  "welcome123!",
]);

export type PasswordPolicyResult = { ok: true } | { ok: false; error: string };

export function passwordPolicyError(password: string): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (password.length > 128) {
    return "Password must be at most 128 characters";
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return "Password must include upper and lower case letters, a number, and a symbol";
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return "Password is too common";
  }
  return null;
}

export function passwordMeetsPolicy(password: string): boolean {
  return passwordPolicyError(password) === null;
}

export function assertPasswordPolicy(password: string): void {
  const error = passwordPolicyError(password);
  if (error) throw new Error(error);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  if (!passwordHash || !passwordHash.startsWith("$2")) return false;
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

export function passwordNeedsRehash(passwordHash: string): boolean {
  const match = /^\$2[aby]?\$(\d{2})\$/.exec(passwordHash);
  if (!match) return true;
  return Number(match[1]) < BCRYPT_ROUNDS;
}

let dummyHashPromise: Promise<string> | null = null;

export async function verifyPasswordOrDummy(password: string, passwordHash: string | null | undefined): Promise<boolean> {
  if (passwordHash) return verifyPassword(password, passwordHash);
  dummyHashPromise ??= hashPassword(randomBytes(18).toString("base64url"));
  await bcrypt.compare(password, await dummyHashPromise);
  return false;
}

export function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*-_=+";
  const all = upper + lower + digits + symbols;
  const pick = (alphabet: string) => alphabet[randomBytes(1)[0] % alphabet.length];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 20) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
