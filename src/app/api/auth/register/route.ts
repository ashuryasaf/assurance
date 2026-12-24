import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession } from "@/lib/session";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { toCurrentUser } from "@/lib/dal";
import { isValidIsraeliId, normaliseIsraeliId } from "@/lib/identity/israeli-id";
import { findUserByIsraeliId } from "@/lib/identity/lookup";
import { hashPassword, passwordPolicyError } from "@/lib/auth/password";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  phone: z.string().min(1),
  idNumber: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const data = await parseJSON(req, schema);
    const policyError = passwordPolicyError(data.password);
    if (policyError) return err(400, policyError);
    const email = data.email.toLowerCase().trim();
    const idNumber = normaliseIsraeliId(data.idNumber);
    if (!idNumber || !isValidIsraeliId(idNumber)) {
      return err(400, "Invalid Israeli ID number");
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return err(409, "Email already registered");
    }
    const existingId = await findUserByIsraeliId(idNumber);
    if (existingId) {
      return err(409, "ID number already registered");
    }

    const passwordHash = await hashPassword(data.password);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone,
        idNumber,
        role: "client",
        permissions: JSON.stringify(["view_own"]),
        isActive: true,
        lastLogin: new Date(),
      },
    });

    await createSession({ userId: user.id, role: user.role, sessionVersion: user.sessionVersion });
    return ok({ user: toCurrentUser(user) });
  } catch (error) {
    return handleError(error);
  }
}
