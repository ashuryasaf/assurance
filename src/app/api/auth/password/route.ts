import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/dal";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { createSession } from "@/lib/session";
import { hashPassword, passwordPolicyError, verifyPassword } from "@/lib/auth/password";

const schema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const { currentPassword, newPassword } = await parseJSON(req, schema);
    const policyError = passwordPolicyError(newPassword);
    if (policyError) return err(400, policyError);
    if (currentPassword === newPassword) return err(400, "New password must be different from the current password");

    const user = await prisma.user.findUnique({ where: { id: me.id } });
    if (!user) return err(404, "User not found");

    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) return err(401, "Current password is incorrect");

    const updated = await prisma.user.update({
      where: { id: me.id },
      data: {
        passwordHash: await hashPassword(newPassword),
        mustChangePassword: false,
        sessionVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await createSession({ userId: updated.id, role: updated.role, sessionVersion: updated.sessionVersion });
    return ok({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
