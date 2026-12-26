import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession } from "@/lib/session";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { toCurrentUser } from "@/lib/dal";
import {
  hashPassword,
  passwordMeetsPolicy,
  passwordNeedsRehash,
  verifyPasswordOrDummy,
} from "@/lib/auth/password";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const MAX_FAILED_LOGINS = 8;
const LOCK_MS = 15 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const { email, password } = await parseJSON(req, schema);
    const normalisedEmail = email.toLowerCase().trim();

    const user = await prisma.user.findUnique({
      where: { email: normalisedEmail },
    });

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      await verifyPasswordOrDummy(password, user.passwordHash);
      return err(429, "Too many login attempts. Try again later.");
    }

    const valid = await verifyPasswordOrDummy(password, user?.isActive ? user.passwordHash : null);
    if (!user || !user.isActive || !valid) {
      if (user?.isActive) {
        const failedLoginCount = user.failedLoginCount + 1;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount,
            lockedUntil: failedLoginCount >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MS) : user.lockedUntil,
          },
        });
      }
      return err(401, "Invalid credentials");
    }

    const passwordHash = passwordNeedsRehash(user.passwordHash) ? await hashPassword(password) : user.passwordHash;
    const mustChangePassword = user.mustChangePassword || !passwordMeetsPolicy(password);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLogin: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
        passwordHash,
        mustChangePassword,
      },
    });

    await createSession({ userId: updated.id, role: updated.role, sessionVersion: updated.sessionVersion });
    return ok({ user: toCurrentUser(updated) });
  } catch (error) {
    return handleError(error);
  }
}
