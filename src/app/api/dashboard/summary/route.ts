import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/dal";
import { clientScopeIdsFor } from "@/lib/scope";
import { handleError, ok } from "@/lib/api";
import { roundMoney } from "@/lib/integrity/hash";

export async function GET() {
  try {
    const me = await requireUser();
    const ids = await clientScopeIdsFor(me);
    const clientFilter = ids ? { clientId: { in: ids } } : {};

    const [policies, documents, portfolios, activity, regulatoryReports, snapshots] = await Promise.all([
      prisma.policy.findMany({ where: clientFilter }),
      prisma.document.findMany({ where: clientFilter }),
      prisma.investmentPortfolio.findMany({
        where: clientFilter,
        include: { investments: true },
      }),
      prisma.activityLog.findMany({
        where: ids ? { userId: { in: ids } } : {},
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.regulatoryReport.findMany({ where: clientFilter, select: { type: true } }),
      prisma.portfolioSnapshot.findMany({
        where: ids ? { clientId: { in: ids } } : {},
        orderBy: { capturedAt: "asc" },
      }),
    ]);

    const totalInvestments = roundMoney(portfolios.reduce((s, p) => s + p.totalValue, 0));
    const totalReturns = roundMoney(
      portfolios.reduce((s, p) => s + p.investments.reduce((si, i) => si + i.returns, 0), 0),
    );
    const activePolicies = policies.filter((p) => p.status === "active");
    const totalPremium = roundMoney(activePolicies.reduce((s, p) => s + monthlyPremium(p.premium, p.premiumFrequency), 0));
    const policyDistribution = aggregateByType(activePolicies);
    const monthlyPremiums = premiumsByMonth(policies);
    const investmentPerformance = snapshotsToSeries(snapshots, totalInvestments, portfolios);

    if (me.role === "client") {
      const last = snapshots.filter((s) => s.clientId === me.id).at(-1);
      const portfolio = portfolios.find((p) => p.clientId === me.id);
      if (portfolio && (!last || last.totalValue !== portfolio.totalValue || daysBetween(last.capturedAt, new Date()) >= 1)) {
        await prisma.portfolioSnapshot.create({
          data: { clientId: me.id, totalValue: portfolio.totalValue, source: "portfolio" },
        });
      }
    }

    return ok({
      summary: {
        totalPolicies: policies.length,
        totalPremium,
        totalDocuments: documents.length,
        totalInvestments,
        totalReturns,
        regulatoryFeeds: regulatoryReports.length,
        regulatoryByType: {
          maslaka: regulatoryReports.some((r) => r.type === "maslaka"),
          har_bituach: regulatoryReports.some((r) => r.type === "har_bituach"),
          gamal_net: regulatoryReports.some((r) => r.type === "gamal_net"),
        },
      },
      policyDistribution,
      monthlyPremiums,
      investmentPerformance,
      activity: activity.map((a) => ({
        id: a.id,
        type: a.type,
        message: a.message,
        icon: a.icon ?? "•",
        time: relativeTime(a.createdAt),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

function monthlyPremium(premium: number, frequency: string): number {
  if (frequency === "annual") return premium / 12;
  if (frequency === "quarterly") return premium / 3;
  return premium;
}

function aggregateByType(policies: { type: string; premium: number; premiumFrequency: string }[]) {
  const map = new Map<string, number>();
  for (const p of policies) {
    map.set(p.type, (map.get(p.type) ?? 0) + monthlyPremium(p.premium, p.premiumFrequency));
  }
  const colors: Record<string, string> = {
    life: "#16325c",
    health: "#1f4e89",
    car: "#2f6cb3",
    home: "#5b8ed8",
    pension: "#c9a227",
    investment: "#d4b44a",
    business: "#93b8ea",
    gemel: "#0f2244",
    travel: "#22c55e",
    kranot: "#8b5cf6",
  };
  const labels: Record<string, string> = {
    life: "חיים",
    health: "בריאות",
    car: "רכב",
    home: "דירה",
    pension: "פנסיה",
    investment: "השקעות",
    business: "עסק",
    gemel: "גמל",
    travel: "נסיעות",
    kranot: "קרנות",
  };
  return Array.from(map.entries()).map(([type, value]) => ({
    name: labels[type] ?? type,
    value: roundMoney(value),
    color: colors[type] ?? "#16325c",
  }));
}

const HE_MONTHS = ["ינו", "פבר", "מרץ", "אפר", "מאי", "יונ", "יול", "אוג", "ספט", "אוק", "נוב", "דצמ"];

function premiumsByMonth(policies: { premium: number; premiumFrequency: string; startDate: Date; endDate: Date; status: string }[]) {
  const now = new Date();
  return HE_MONTHS.map((month, i) => {
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), i + 1, 0, 23, 59, 59));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), i, 1));
    const value = policies
      .filter((p) => p.status === "active" && p.startDate <= monthEnd && p.endDate >= monthStart)
      .reduce((s, p) => s + monthlyPremium(p.premium, p.premiumFrequency), 0);
    return { month, value: roundMoney(value) };
  });
}

function snapshotsToSeries(
  snapshots: { clientId: string; capturedAt: Date; totalValue: number }[],
  current: number,
  portfolios: { clientId: string; totalValue: number }[],
) {
  const now = new Date();
  const clientIds = Array.from(new Set([
    ...snapshots.map((s) => s.clientId),
    ...portfolios.map((p) => p.clientId),
  ]));
  return HE_MONTHS.map((month, i) => {
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), i + 1, 0, 23, 59, 59));
    let value = 0;
    for (const clientId of clientIds) {
      const last = snapshots.filter((s) => s.clientId === clientId && s.capturedAt <= monthEnd).at(-1);
      if (last) value += last.totalValue;
      else if (i === now.getUTCMonth()) {
        value += portfolios.find((p) => p.clientId === clientId)?.totalValue ?? 0;
      }
    }
    if (clientIds.length === 0 && i === now.getUTCMonth()) value = current;
    return { month, value: roundMoney(value) };
  });
}

function daysBetween(a: Date, b: Date): number {
  return Math.abs(b.getTime() - a.getTime()) / 86400000;
}

function relativeTime(date: Date): string {
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "ממש עכשיו";
  if (diffSec < 3600) return `לפני ${Math.floor(diffSec / 60)} דקות`;
  if (diffSec < 86400) return `לפני ${Math.floor(diffSec / 3600)} שעות`;
  if (diffSec < 86400 * 7) return `לפני ${Math.floor(diffSec / 86400)} ימים`;
  if (diffSec < 86400 * 30) return `לפני ${Math.floor(diffSec / 86400 / 7)} שבועות`;
  return date.toISOString().split("T")[0];
}
