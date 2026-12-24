import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, err } from "@/lib/api";
import { safeJSON } from "@/lib/json";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser();
    const { id } = await ctx.params;
    const report = await prisma.report.findUnique({ where: { id } });
    if (!report) return err(404, "Report not found");
    const ids = await clientScopeIdsFor(me);
    if (ids && !ids.includes(report.generatedById) && me.role === "client") {
      throw new HttpError(403, "Forbidden");
    }
    if (ids && me.role !== "client" && !ids.includes(report.generatedById) && me.id !== report.generatedById) {
      // agents may download reports they generated
      if (report.generatedById !== me.id && me.role !== "admin" && me.role !== "super_admin" && me.role !== "agency_owner") {
        throw new HttpError(403, "Forbidden");
      }
    }

    const data = safeJSON<Record<string, unknown>>(report.data, {});
    const body = JSON.stringify({ title: report.title, type: report.type, generatedAt: report.generatedAt, data }, null, 2);
    return new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="report-${report.id}.json"`,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
