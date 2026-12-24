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
    if (me.role !== "admin" && me.role !== "super_admin" && report.generatedById !== me.id) {
      const generator = await prisma.user.findUnique({
        where: { id: report.generatedById },
        select: { agencyId: true },
      });
      const sameAgency = me.role !== "client" && Boolean(me.agencyId && generator?.agencyId && me.agencyId === generator.agencyId);
      const ids = await clientScopeIdsFor(me);
      const inClientScope = Boolean(ids?.includes(report.generatedById));
      if (!sameAgency && !inClientScope) throw new HttpError(403, "Forbidden");
    }

    const data = safeJSON<Record<string, unknown>>(report.data, {});
    if (report.format === "excel") {
      const body = JSON.stringify({ title: report.title, type: report.type, generatedAt: report.generatedAt, data }, null, 2);
      return new Response(body, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="report-${report.id}.json"`,
        },
      });
    }

    const rows = Object.entries(data)
      .map(([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(formatValue(value))}</td></tr>`)
      .join("");
    const html = `<!doctype html>
<html lang="he" dir="rtl">
<head><meta charset="utf-8"><title>${escapeHtml(report.title)}</title></head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <p>${escapeHtml(report.type)} · ${escapeHtml(report.generatedAt.toISOString())}</p>
  <table border="1" cellpadding="8" cellspacing="0">${rows}</table>
</body>
</html>`;
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="report-${report.id}.html"`,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

function formatValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
