import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { canAccessClient, clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok, parseJSON } from "@/lib/api";
import { runAssessment } from "@/lib/assessment/persist";
import { assessmentIntegrity, storedAssessmentPayload } from "@/lib/assessment/engine";
import { safeJSON } from "@/lib/json";

export async function GET(req: Request) {
  try {
    const me = await requireUser();
    const url = new URL(req.url);
    const clientId = url.searchParams.get("clientId");
    const ids = await clientScopeIdsFor(me);
    const where: { clientId?: string | { in: string[] } } = {};
    if (clientId) {
      if (!(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");
      where.clientId = clientId;
    } else if (ids) {
      where.clientId = { in: ids };
    }
    const assessments = await prisma.assessment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { findings: { orderBy: { id: "asc" } } },
    });
    return ok({
      assessments: assessments.map((a) => {
        const summary = safeJSON(a.summary, {});
        const findings = a.findings.map((f) => ({
          id: f.id,
          severity: f.severity,
          category: f.category,
          title: f.title,
          detail: f.detail,
          evidence: safeJSON(f.evidence, {}),
          recommendation: f.recommendation,
        }));
        const integrityOk = assessmentIntegrity(storedAssessmentPayload({
          summary,
          score: a.score,
          level: a.level,
          findings,
        })) === a.integritySha256;
        return {
          id: a.id,
          clientId: a.clientId,
          kind: a.kind,
          status: a.status,
          score: a.score,
          level: a.level,
          integritySha256: a.integritySha256,
          integrityOk,
          createdAt: a.createdAt.toISOString(),
          summary,
          findings,
        };
      }),
    });
  } catch (error) {
    return handleError(error);
  }
}

const schema = z.object({
  clientId: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const body = await parseJSON(req, schema);
    const clientId = body.clientId || me.id;
    if (!(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");
    const result = await runAssessment(clientId, me.id);
    return ok({
      assessment: {
        id: result.assessment.id,
        clientId,
        score: result.assessment.score,
        level: result.assessment.level,
        integritySha256: result.assessment.integritySha256,
        summary: result.profile,
        findings: result.findings,
        createdAt: result.assessment.createdAt.toISOString(),
      },
    }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
