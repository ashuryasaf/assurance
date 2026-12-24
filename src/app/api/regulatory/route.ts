import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { canAccessClient } from "@/lib/scope";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { serializeRegulatory } from "@/lib/serializers";
import { runAssessment } from "@/lib/assessment/persist";
import { isMislakaConfigured } from "@/lib/mislaka/client";

export async function GET(req: Request) {
  try {
    const me = await requireUser();
    const url = new URL(req.url);
    const clientId = url.searchParams.get("clientId") || me.id;
    if (!(await canAccessClient(me, clientId))) {
      throw new HttpError(403, "Forbidden");
    }
    const reports = await prisma.regulatoryReport.findMany({
      where: { clientId },
      orderBy: { createdAt: "desc" },
    });
    return ok({
      reports: reports.map((r) => serializeRegulatory(r)),
      mislakaConfigured: isMislakaConfigured(),
      mislakaTokenPresent: isMislakaConfigured(),
    });
  } catch (error) {
    return handleError(error);
  }
}

const fetchSchema = z.object({
  type: z.enum(["maslaka", "har_bituach", "gamal_net"]),
  clientId: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const body = await parseJSON(req, fetchSchema);
    const clientId = body.clientId || me.id;
    if (!(await canAccessClient(me, clientId))) {
      throw new HttpError(403, "Forbidden");
    }
    const existing = await prisma.regulatoryReport.findUnique({
      where: { clientId_type: { clientId, type: body.type } },
    });
    if (!existing) {
      return err(404, "No imported regulatory data on file. Upload a clearinghouse export first.");
    }

    const assessment = await runAssessment(clientId, me.id);
    const insights = assessment.findings.map((f) => `${f.title}: ${f.detail}`);
    const updated = await prisma.regulatoryReport.update({
      where: { id: existing.id },
      data: {
        status: "analyzed",
        analyzedAt: new Date(),
        aiInsights: JSON.stringify(insights),
      },
    });
    return ok({
      report: serializeRegulatory(updated),
      assessment: {
        id: assessment.assessment.id,
        score: assessment.assessment.score,
        integritySha256: assessment.assessment.integritySha256,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
