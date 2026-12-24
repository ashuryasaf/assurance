import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, requireRole, HttpError } from "@/lib/dal";
import { canAccessClient, clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok, parseJSON } from "@/lib/api";
import { syncPolicyInvoices } from "@/lib/billing/invoices";
import { roundMoney } from "@/lib/integrity/hash";

export async function GET(req: Request) {
  try {
    const me = await requireUser();
    const url = new URL(req.url);
    const clientId = url.searchParams.get("clientId");
    if (clientId && !(await canAccessClient(me, clientId))) throw new HttpError(403, "Forbidden");
    const ids = clientId ? [clientId] : await clientScopeIdsFor(me);
    if (clientId) {
      await syncPolicyInvoices(clientId);
    } else if (ids) {
      for (const id of ids) await syncPolicyInvoices(id);
    } else {
      await syncPolicyInvoices();
    }

    const invoices = await prisma.premiumInvoice.findMany({
      where: ids ? { clientId: { in: ids } } : {},
      include: { policy: { select: { policyNumber: true, provider: true, type: true } }, payments: true },
      orderBy: { dueDate: "desc" },
      take: 200,
    });

    const billed = roundMoney(invoices.reduce((s, i) => s + i.amount, 0));
    const collected = roundMoney(
      invoices.reduce((s, i) => s + i.payments.reduce((ps, p) => ps + p.amount, 0), 0),
    );

    return ok({
      summary: {
        billed,
        collected,
        outstanding: roundMoney(billed - collected),
        overdue: invoices.filter((i) => i.status === "overdue").length,
      },
      invoices: invoices.map((i) => ({
        id: i.id,
        policyNumber: i.policy.policyNumber,
        provider: i.policy.provider,
        type: i.policy.type,
        amount: i.amount,
        status: i.status,
        dueDate: i.dueDate.toISOString().slice(0, 10),
        paidAt: i.paidAt?.toISOString() ?? null,
        periodStart: i.periodStart.toISOString().slice(0, 10),
        periodEnd: i.periodEnd.toISOString().slice(0, 10),
        payments: i.payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          method: p.method,
          reference: p.reference,
          paidAt: p.paidAt.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const paySchema = z.object({
  invoiceId: z.string().min(1),
  amount: z.number().positive(),
  method: z.string().min(1),
  reference: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireRole("agent");
    const body = await parseJSON(req, paySchema);
    const payment = await prisma.$transaction(async (tx) => {
      const invoice = await tx.premiumInvoice.findUnique({
        where: { id: body.invoiceId },
        include: { payments: true },
      });
      if (!invoice) throw new HttpError(404, "Invoice not found");
      if (!(await canAccessClient(me, invoice.clientId))) throw new HttpError(403, "Forbidden");

      const already = roundMoney(invoice.payments.reduce((s, p) => s + p.amount, 0));
      const next = roundMoney(already + body.amount);
      if (next - invoice.amount > 0.009) {
        throw new HttpError(400, "Payment exceeds invoice amount");
      }

      const created = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: roundMoney(body.amount),
          method: body.method,
          reference: body.reference ?? null,
          recordedById: me.id,
        },
      });

      const paid = next + 0.009 >= invoice.amount;
      await tx.premiumInvoice.update({
        where: { id: invoice.id },
        data: { status: paid ? "paid" : invoice.status, paidAt: paid ? new Date() : invoice.paidAt },
      });
      return created;
    });

    return ok({ payment: { id: payment.id, amount: payment.amount } }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
