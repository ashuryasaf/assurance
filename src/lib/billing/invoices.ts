import "server-only";
import { prisma } from "@/lib/db";
import { roundMoney } from "@/lib/integrity/hash";

function periodBounds(date: Date, frequency: string): { start: Date; end: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  if (frequency === "annual") {
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const yearEnd = new Date(Date.UTC(date.getUTCFullYear(), 11, 31, 23, 59, 59));
    return { start: yearStart, end: yearEnd };
  }
  if (frequency === "quarterly") {
    const q = Math.floor(date.getUTCMonth() / 3) * 3;
    const qStart = new Date(Date.UTC(date.getUTCFullYear(), q, 1));
    const qEnd = new Date(Date.UTC(date.getUTCFullYear(), q + 3, 0, 23, 59, 59));
    return { start: qStart, end: qEnd };
  }
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0, 23, 59, 59));
  return { start, end };
}

export async function syncPolicyInvoices(clientId?: string): Promise<number> {
  const policies = await prisma.policy.findMany({
    where: {
      status: "active",
      ...(clientId ? { clientId } : {}),
    },
  });
  const now = new Date();
  let created = 0;
  for (const policy of policies) {
    if (policy.startDate > now || policy.endDate < now) continue;
    const { start, end } = periodBounds(now, policy.premiumFrequency);
    const existing = await prisma.premiumInvoice.findUnique({
      where: { policyId_periodStart: { policyId: policy.id, periodStart: start } },
    });
    if (existing) continue;
    await prisma.premiumInvoice.create({
      data: {
        policyId: policy.id,
        clientId: policy.clientId,
        periodStart: start,
        periodEnd: end,
        amount: roundMoney(policy.premium),
        status: "due",
        dueDate: start,
      },
    });
    created += 1;
  }

  await prisma.premiumInvoice.updateMany({
    where: {
      status: "due",
      dueDate: { lt: now },
      ...(clientId ? { clientId } : {}),
    },
    data: { status: "overdue" },
  });
  return created;
}
