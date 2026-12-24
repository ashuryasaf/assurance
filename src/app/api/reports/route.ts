import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, requireRole } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok, parseJSON } from "@/lib/api";
import { serializeReport } from "@/lib/serializers";
import { roundMoney } from "@/lib/integrity/hash";

export async function GET() {
  try {
    const me = await requireUser();
    const ids = await clientScopeIdsFor(me);
    const where = ids ? { generatedById: { in: ids } } : {};
    const reports = await prisma.report.findMany({ where, orderBy: { generatedAt: "desc" } });
    return ok({ reports: reports.map((r) => serializeReport(r)) });
  } catch (error) {
    return handleError(error);
  }
}

const schema = z.object({
  title: z.string().min(1),
  type: z.string().min(1),
  format: z.enum(["pdf", "excel", "html"]).default("html"),
  filters: z.record(z.string(), z.string()).optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireRole("agent");
    const data = await parseJSON(req, schema);
    const ids = await clientScopeIdsFor(me);
    const clientFilter = ids ? { clientId: { in: ids } } : {};

    const [policies, invoices, assessments] = await Promise.all([
      prisma.policy.findMany({ where: clientFilter }),
      prisma.premiumInvoice.findMany({ where: clientFilter, include: { payments: true } }),
      prisma.assessment.findMany({ where: clientFilter, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);

    const billed = roundMoney(invoices.reduce((s, i) => s + i.amount, 0));
    const collected = roundMoney(invoices.reduce((s, i) => s + i.payments.reduce((ps, p) => ps + p.amount, 0), 0));
    const payload = {
      generatedAt: new Date().toISOString(),
      policies: policies.length,
      activePolicies: policies.filter((p) => p.status === "active").length,
      monthlyPremium: roundMoney(
        policies
          .filter((p) => p.status === "active")
          .reduce((s, p) => s + monthlyPremium(p.premium, p.premiumFrequency), 0),
      ),
      billed,
      collected,
      outstanding: roundMoney(billed - collected),
      assessments: assessments.map((a) => ({ id: a.id, clientId: a.clientId, score: a.score, level: a.level })),
    };

    const report = await prisma.report.create({
      data: {
        title: data.title,
        type: data.type,
        format: data.format === "pdf" ? "html" : data.format,
        status: "ready",
        filters: data.filters ? JSON.stringify(data.filters) : null,
        data: JSON.stringify(payload),
        generatedById: me.id,
      },
    });
    return ok({ report: serializeReport(report) }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

function monthlyPremium(premium: number, frequency: string): number {
  if (frequency === "annual") return premium / 12;
  if (frequency === "quarterly") return premium / 3;
  return premium;
}
