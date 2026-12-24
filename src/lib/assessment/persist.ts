import "server-only";
import { prisma } from "@/lib/db";
import { canonicalJson, sha256Hex } from "@/lib/integrity/hash";
import { factsFromGamalNet, factsFromHarBituach, factsFromMaslaka } from "./parse-regulatory";
import { assessCustomer, assessmentIntegrity, buildCustomer360, storedAssessmentPayload } from "./engine";
import type { AssessmentFactInput } from "./types";
import { safeJSON } from "@/lib/json";
import type { GamalNetData, HarBituachData, MaslakaData } from "@/lib/types";

export async function collectClientFacts(clientId: string): Promise<AssessmentFactInput[]> {
  const [policies, documents, regulatory, portfolio, invoices, stored] = await Promise.all([
    prisma.policy.findMany({ where: { clientId } }),
    prisma.document.findMany({ where: { clientId } }),
    prisma.regulatoryReport.findMany({ where: { clientId } }),
    prisma.investmentPortfolio.findUnique({ where: { clientId }, include: { investments: true } }),
    prisma.premiumInvoice.findMany({ where: { clientId } }),
    prisma.assessmentFact.findMany({ where: { clientId } }),
  ]);

  const facts: AssessmentFactInput[] = [];
  const storedSources = new Set(stored.map((row) => row.source));

  for (const p of policies) {
    if (p.status !== "active") continue;
    const factType =
      p.type === "pension" ? "pension_account" : p.type === "gemel" || p.type === "kranot" ? "gemel_account" : "insurance_policy";
    facts.push({
      source: "policy",
      factType,
      label: p.policyNumber,
      sourceRef: p.id,
      value: {
        policyNumber: p.policyNumber,
        accountNumber: p.policyNumber,
        type: p.type,
        provider: p.provider,
        status: p.status,
        premium: p.premium,
        coverageAmount: p.coverageAmount,
        startDate: p.startDate.toISOString().slice(0, 10),
        endDate: p.endDate.toISOString().slice(0, 10),
      },
    });
  }

  for (const report of regulatory) {
    // Imported files persist both AssessmentFact rows and a display snapshot.
    // Prefer the stored facts so totals are never counted twice.
    if (storedSources.has(report.type)) continue;
    const data = safeJSON<unknown>(report.data, {});
    if (report.type === "maslaka") facts.push(...factsFromMaslaka(data as MaslakaData, report.id));
    if (report.type === "har_bituach") facts.push(...factsFromHarBituach(data as HarBituachData, report.id));
    if (report.type === "gamal_net") facts.push(...factsFromGamalNet(data as GamalNetData, report.id));
  }

  if (portfolio) {
    for (const inv of portfolio.investments) {
      facts.push({
        source: "investment",
        factType: "investment",
        label: inv.name,
        sourceRef: inv.id,
        value: { name: inv.name, type: inv.type, value: inv.value, returns: inv.returns },
      });
    }
  }

  for (const inv of invoices) {
    facts.push({
      source: "billing",
      factType: "billing",
      label: inv.id,
      sourceRef: inv.id,
      value: { amount: inv.amount, status: inv.status, dueDate: inv.dueDate.toISOString() },
    });
  }

  for (const doc of documents) {
    facts.push({
      source: "document",
      factType: "identity",
      label: doc.name,
      sourceRef: doc.id,
      sha256: doc.sha256 ?? undefined,
      value: { name: doc.name, type: doc.type, status: doc.status, sha256: doc.sha256 },
    });
  }

  for (const row of stored) {
    facts.push({
      source: row.source as AssessmentFactInput["source"],
      factType: row.factType as AssessmentFactInput["factType"],
      label: row.label,
      sourceRef: row.sourceRef ?? undefined,
      sha256: row.sha256 ?? undefined,
      value: safeJSON<Record<string, unknown>>(row.value, {}),
    });
  }

  return dedupeFacts(facts);
}

function dedupeFacts(facts: AssessmentFactInput[]): AssessmentFactInput[] {
  const seen = new Set<string>();
  const out: AssessmentFactInput[] = [];
  for (const fact of facts) {
    const key = `${fact.source}|${fact.factType}|${fact.label}|${fact.sourceRef ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(fact);
  }
  return out;
}

export async function replaceImportedFacts(
  clientId: string,
  source: string,
  facts: AssessmentFactInput[],
): Promise<number> {
  await prisma.$transaction(async (tx) => {
    await tx.assessmentFact.deleteMany({ where: { clientId, source } });
    if (facts.length === 0) return;
    await tx.assessmentFact.createMany({
      data: facts.map((fact) => ({
        clientId,
        source,
        factType: fact.factType,
        label: fact.label,
        value: JSON.stringify(fact.value),
        sourceRef: fact.sourceRef ?? null,
        sha256: fact.sha256 ?? sha256Hex(canonicalJson(fact.value)),
      })),
    });
  });
  return facts.length;
}

export async function runAssessment(clientId: string, createdById: string) {
  const facts = await collectClientFacts(clientId);
  const profile = buildCustomer360(clientId, facts);
  const result = assessCustomer(profile, facts);

  const assessment = await prisma.$transaction(async (tx) => {
    const created = await tx.assessment.create({
      data: {
        clientId,
        createdById,
        kind: "customer_360",
        status: "ready",
        score: result.score,
        level: result.level,
        summary: JSON.stringify(profile),
        integritySha256: "pending",
        findings: {
          create: result.findings.map((f) => ({
            severity: f.severity,
            category: f.category,
            title: f.title,
            detail: f.detail,
            evidence: JSON.stringify(f.evidence),
            recommendation: f.recommendation ?? null,
          })),
        },
      },
      include: { findings: true },
    });

    const integritySha256 = assessmentIntegrity(storedAssessmentPayload({
      summary: safeJSON(created.summary, profile),
      score: created.score,
      level: created.level,
      findings: created.findings.map((finding) => ({
        ...finding,
        evidence: safeJSON(finding.evidence, {}),
      })),
    }));
    return tx.assessment.update({
      where: { id: created.id },
      data: { integritySha256 },
      include: { findings: true },
    });
  });

  await prisma.activityLog.create({
    data: {
      userId: createdById,
      type: "assessment",
      message: `הערכת תיק הושלמה · ציון ${result.score}`,
      icon: "🧠",
    },
  });

  return { assessment, profile, findings: result.findings };
}
