import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok } from "@/lib/api";

export async function GET() {
  try {
    const me = await requireUser();
    const ids = await clientScopeIdsFor(me);
    const clients = await prisma.user.findMany({
      where: {
        role: "client",
        ...(ids ? { id: { in: ids } } : {}),
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, idNumber: true, email: true },
    });
    return ok({ clients });
  } catch (error) {
    return handleError(error);
  }
}
