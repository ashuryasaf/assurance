import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { canAccessClient } from "@/lib/scope";
import { handleError, ok } from "@/lib/api";
import { isMislakaConfigured } from "@/lib/mislaka/client";

export async function GET(req: Request) {
  try {
    const me = await requireUser();
    const url = new URL(req.url);
    const clientId = url.searchParams.get("clientId") || me.id;
    if (!(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");

    const [institutions, connections, reports] = await Promise.all([
      prisma.institution.findMany({ where: { isActive: true }, orderBy: { nameHe: "asc" } }),
      prisma.companyConnection.findMany({
        where: { clientId },
        include: { institution: true },
      }),
      prisma.regulatoryReport.findMany({ where: { clientId } }),
    ]);

    const reportByType = Object.fromEntries(reports.map((r) => [r.type, r]));
    const sources = [
      { source: "maslaka", code: "MISLAKA", report: reportByType.maslaka },
      { source: "har_bituach", code: "HARBITUACH", report: reportByType.har_bituach },
      { source: "gamal_net", code: "GEMELNET", report: reportByType.gamal_net },
    ].map((s) => ({
      source: s.source,
      configured: s.source === "maslaka" ? isMislakaConfigured() : false,
      status: s.report ? "imported" : "disconnected",
      lastSyncAt: s.report?.fetchedAt?.toISOString() ?? null,
    }));

    return ok({
      mislakaConfigured: isMislakaConfigured(),
      mislakaTokenPresent: isMislakaConfigured(),
      sources,
      connections: connections.map((c) => ({
        id: c.id,
        source: c.source,
        status: c.status,
        lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
        lastError: c.lastError,
        institution: c.institution
          ? { code: c.institution.code, nameHe: c.institution.nameHe, kind: c.institution.kind }
          : null,
      })),
      institutions: institutions.map((i) => ({
        id: i.id,
        code: i.code,
        nameHe: i.nameHe,
        nameEn: i.nameEn,
        kind: i.kind,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
