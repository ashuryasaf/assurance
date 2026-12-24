import { prisma } from "@/lib/db";
import { handleError, ok } from "@/lib/api";
import { safeJSON } from "@/lib/json";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const kind = url.searchParams.get("kind");
    const institutions = await prisma.institution.findMany({
      where: { isActive: true, ...(kind ? { kind } : {}) },
      orderBy: [{ kind: "asc" }, { nameHe: "asc" }],
    });
    return ok({
      institutions: institutions.map((i) => ({
        id: i.id,
        code: i.code,
        nameHe: i.nameHe,
        nameEn: i.nameEn,
        kind: i.kind,
        aliases: safeJSON<string[]>(i.aliases, []),
        mislakaCode: i.mislakaCode,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
