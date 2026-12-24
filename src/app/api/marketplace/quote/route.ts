import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, HttpError } from "@/lib/dal";
import { canAccessClient } from "@/lib/scope";
import { handleError, ok, parseJSON, err } from "@/lib/api";
import { upsertLeadFromClient } from "@/lib/crm/from-client";
import { serializeLead } from "@/lib/crm/serializers";

const schema = z.object({
  productId: z.string().optional(),
  institutionId: z.string().optional(),
  clientId: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const body = await parseJSON(req, schema);
    const clientId = me.role === "client" ? me.id : body.clientId;
    if (!clientId) return err(400, "clientId is required");
    if (!(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");

    const product = body.productId
      ? await prisma.marketplaceProduct.findUnique({ where: { id: body.productId } })
      : null;
    const institution = body.institutionId
      ? await prisma.institution.findUnique({ where: { id: body.institutionId } })
      : null;
    if (!product && !institution) return err(400, "Provide a product or institution");

    const label = product
      ? `${product.name} · ${product.provider}`
      : `${institution?.nameHe ?? ""} · ${institution?.kind ?? ""}`;
    let lead;
    try {
      lead = await upsertLeadFromClient(me, clientId, {
        source: "marketplace",
        notes: `בקשת הצעת מחיר: ${label}`,
        customerType: "insurance",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not open a quote request";
      if (message.includes("tenant") || message.includes("not allowed") || message === "Forbidden") {
        return err(403, message);
      }
      return err(409, message);
    }

    const communication = await prisma.leadCommunication.create({
      data: {
        leadId: lead.id,
        channel: "other",
        direction: me.role === "client" ? "inbound" : "outbound",
        outcome: "interested",
        summary: `בקשת הצעת מחיר: ${label}`,
      },
    });

    if (me.role === "client") {
      return ok({ requested: true, communicationId: communication.id }, { status: 201 });
    }
    return ok({ lead: serializeLead(lead), communicationId: communication.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
