import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/dal";
import { handleError, ok } from "@/lib/api";
import { roundMoney } from "@/lib/integrity/hash";

function annualized(premium: number, frequency: string): number {
  if (frequency === "annual") return premium;
  if (frequency === "quarterly") return premium * 4;
  return premium * 12;
}

export async function GET() {
  try {
    const me = await requireRole("agent");
    const agentScope = me.role === "super_admin" || me.role === "admin" ? {} : { agencyId: me.agencyId ?? undefined };

    const agents = await prisma.user.findMany({
      where: { ...agentScope, role: { in: ["agent", "sub_agent"] } },
      select: { id: true, firstName: true, lastName: true, agencyId: true },
    });
    const agentIds = agents.map((a) => a.id);

    const [policyGroups, leadGroups, policies] = await Promise.all([
      prisma.policy.groupBy({
        by: ["agentId"],
        where: { agentId: { in: agentIds } },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["agentId"],
        where: { agentId: { in: agentIds } },
        _count: { _all: true },
      }),
      prisma.policy.findMany({
        where: { agentId: { in: agentIds }, status: "active" },
        select: { agentId: true, premium: true, premiumFrequency: true },
      }),
    ]);

    const policiesByAgent = new Map(policyGroups.map((g) => [g.agentId, g]));
    const leadsByAgent = new Map(leadGroups.map((g) => [g.agentId ?? "", g]));
    const revenueByAgent = new Map<string, number>();
    for (const policy of policies) {
      revenueByAgent.set(
        policy.agentId,
        (revenueByAgent.get(policy.agentId) ?? 0) + annualized(policy.premium, policy.premiumFrequency),
      );
    }

    const performance = agents.map((agent) => {
      const group = policiesByAgent.get(agent.id);
      const leads = leadsByAgent.get(agent.id);
      return {
        name: `${agent.firstName} ${agent.lastName}`,
        policies: group?._count._all ?? 0,
        clients: leads?._count._all ?? 0,
        revenue: roundMoney(revenueByAgent.get(agent.id) ?? 0),
      };
    });

    return ok({ agentPerformance: performance });
  } catch (error) {
    return handleError(error);
  }
}
