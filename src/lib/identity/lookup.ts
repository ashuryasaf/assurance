import "server-only";
import { prisma } from "@/lib/db";
import { normaliseIsraeliId } from "@/lib/identity/israeli-id";

export async function findUserByIsraeliId(idNumber: string) {
  const normalised = normaliseIsraeliId(idNumber);
  if (!normalised) return null;
  const exact = await prisma.user.findUnique({ where: { idNumber: normalised } });
  if (exact) return exact;
  const users = await prisma.user.findMany({ select: { id: true, idNumber: true } });
  const match = users.find((user) => normaliseIsraeliId(user.idNumber) === normalised);
  if (!match) return null;
  return prisma.user.findUnique({ where: { id: match.id } });
}
