import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireRole, HttpError } from "@/lib/dal";
import { canAccessClient } from "@/lib/scope";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { upsertLeadFromClient } from "@/lib/crm/from-client";
import { serializeLead } from "@/lib/crm/serializers";

const schema = z.object({
  clientId: z.string().min(1),
  assessmentId: z.string().min(1),
  findingId: z.string().optional(),
  title: z.string().min(1),
  detail: z.string().optional(),
  recommendation: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireRole("agent");
    const body = await parseJSON(req, schema);
    if (!(await canAccessClient(me, body.clientId))) throw new HttpError(403, "Forbidden");

    const assessment = await prisma.assessment.findUnique({
      where: { id: body.assessmentId },
      include: { findings: true },
    });
    if (!assessment || assessment.clientId !== body.clientId) {
      return err(404, "Assessment not found");
    }
    const finding = body.findingId
      ? assessment.findings.find((row) => row.id === body.findingId)
      : assessment.findings.find((row) => row.title === body.title);
    if (!finding) return err(404, "Finding not found");

    const summary = [finding.title, finding.detail, finding.recommendation].filter(Boolean).join(" — ");
    let lead;
    try {
      lead = await upsertLeadFromClient(me, body.clientId, {
        source: "assessment",
        notes: summary,
        customerType: "insurance",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not open CRM follow-up";
      if (message.includes("tenant") || message.includes("not allowed")) return err(403, message);
      return err(409, message);
    }

    const communication = await prisma.leadCommunication.create({
      data: {
        leadId: lead.id,
        channel: "other",
        direction: "outbound",
        outcome: "follow_up",
        summary,
      },
    });
    const updatedLead = await prisma.lead.update({
      where: { id: lead.id },
      data: { lastCallOutcome: "follow_up", status: lead.status === "new" ? "contacted" : lead.status },
    });

    return ok({
      lead: serializeLead(updatedLead),
      communicationId: communication.id,
    }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
