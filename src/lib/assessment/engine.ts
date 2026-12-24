import { matchInstitution } from "@/lib/institutions/catalog";
import { roundMoney, safeNumber, sha256Hex, canonicalJson } from "@/lib/integrity/hash";
import type {
  AssessmentFactInput,
  AssessmentFindingInput,
  Customer360,
} from "./types";

const COVERAGE_LINES = ["life", "health", "car", "home"] as const;

const BRAND_FAMILY: Record<string, string> = {
  migdal_pension: "migdal",
  harel_pension: "harel",
  clal_pension: "clal",
  phoenix_pension: "phoenix",
  menora_pension: "menora",
};

function accountNumberOf(fact: AssessmentFactInput): string {
  return firstText(fact.value.policyNumber, fact.value.accountNumber);
}

function holdingName(fact: AssessmentFactInput): string {
  return firstText(fact.value.fundName, fact.value.accountName, fact.value.productName, fact.value.name);
}

function holdingProvider(fact: AssessmentFactInput): string {
  return firstText(fact.value.provider, fact.value.company).toLowerCase();
}

function holdingInstitution(fact: AssessmentFactInput): string {
  const code = firstText(fact.value.institutionCode);
  const resolved = code || matchInstitution(holdingProvider(fact))?.code || holdingProvider(fact);
  const normalized = resolved.toLowerCase();
  return BRAND_FAMILY[normalized] ?? normalized;
}

function sameNumberedHolding(left: AssessmentFactInput, right: AssessmentFactInput): boolean {
  if (accountNumberOf(left) !== accountNumberOf(right)) return false;
  const leftInstitution = holdingInstitution(left);
  const rightInstitution = holdingInstitution(right);
  if (!leftInstitution || !rightInstitution) return false;
  return leftInstitution === rightInstitution;
}

function preferRank(fact: AssessmentFactInput, prefer: "policy" | "imported"): number {
  const preferred = prefer === "policy" ? fact.source === "policy" : fact.source !== "policy";
  return preferred ? 1 : 0;
}

function positiveAmount(value: unknown): boolean {
  if (value == null || value === "") return false;
  return safeNumber(value) > 0;
}

function holdingBalance(fact: AssessmentFactInput): string {
  if (!positiveAmount(fact.value.balance)) return "";
  return String(roundMoney(safeNumber(fact.value.balance)));
}

function holdingAmount(fact: AssessmentFactInput): string {
  if (positiveAmount(fact.value.balance)) {
    return String(roundMoney(safeNumber(fact.value.balance)));
  }
  const amount = fact.value.premium ?? fact.value.coverageAmount;
  if (amount == null || amount === "") return "";
  return String(roundMoney(safeNumber(amount)));
}

function holdingFeeEvidence(fact: AssessmentFactInput): boolean {
  return (
    positiveAmount(fact.value.monthlyContribution) ||
    positiveAmount(fact.value.employerContribution) ||
    positiveAmount(fact.value.deposits) ||
    positiveAmount(fact.value.managementFee)
  );
}

function fillMissing(base: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const merged = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (value == null || value === "") continue;
    if (merged[key] == null || merged[key] === "") merged[key] = value;
  }
  return merged;
}

function mergeNumberedHoldings(
  left: AssessmentFactInput,
  right: AssessmentFactInput,
  prefer: "policy" | "imported",
): AssessmentFactInput {
  let primary = left;
  let secondary = right;
  if (preferRank(right, prefer) > preferRank(left, prefer)) {
    primary = right;
    secondary = left;
  } else if (preferRank(right, prefer) === preferRank(left, prefer)) {
    const leftLabeled = Boolean(holdingInstitution(left));
    const rightLabeled = Boolean(holdingInstitution(right));
    if (!leftLabeled && rightLabeled) {
      primary = right;
      secondary = left;
    } else if (leftLabeled === rightLabeled) {
      const leftBalance = holdingBalance(left);
      const rightBalance = holdingBalance(right);
      if (!leftBalance && rightBalance) {
        primary = right;
        secondary = left;
      }
    }
  }

  const value = fillMissing(primary.value, secondary.value);
  for (const key of ["balance", "monthlyContribution", "employerContribution", "deposits", "managementFee"] as const) {
    if (!positiveAmount(value[key]) && positiveAmount(secondary.value[key])) {
      value[key] = secondary.value[key];
    }
  }

  return {
    ...primary,
    label: firstText(primary.label, secondary.label) || primary.label,
    value,
  };
}

function looseIdentity(fact: AssessmentFactInput): string {
  return [holdingProvider(fact), holdingName(fact).toLowerCase()].join("|");
}

function exactIdentity(fact: AssessmentFactInput): string {
  return `${looseIdentity(fact)}|${holdingAmount(fact)}`;
}

function isHeld(fact: AssessmentFactInput): boolean {
  const status = String(fact.value.status ?? "").trim().toLowerCase();
  if (!status) return true;
  return !/cancel|expired|closed|inactive|terminated|מבוטל|בוטל|פג תוקף|לא פעיל|סגור/.test(status);
}

function uniqueByAccount(facts: AssessmentFactInput[], prefer: "policy" | "imported" = "policy"): AssessmentFactInput[] {
  const ordered = [...facts].sort((a, b) => {
    const aPreferred = prefer === "policy" ? a.source === "policy" : a.source !== "policy";
    const bPreferred = prefer === "policy" ? b.source === "policy" : b.source !== "policy";
    return Number(bPreferred) - Number(aPreferred);
  });

  const numbered: AssessmentFactInput[] = [];
  const unlabeled: AssessmentFactInput[] = [];
  const unnumbered: AssessmentFactInput[] = [];
  for (const fact of ordered) {
    const number = accountNumberOf(fact);
    if (number) {
      if (!holdingInstitution(fact)) {
        unlabeled.push(fact);
        continue;
      }
      const existing = numbered.findIndex((other) => sameNumberedHolding(other, fact));
      if (existing >= 0) {
        numbered[existing] = mergeNumberedHoldings(numbered[existing], fact, prefer);
        continue;
      }
      numbered.push(fact);
      continue;
    }
    unnumbered.push(fact);
  }

  for (const fact of unlabeled) {
    const matchIndexes = numbered
      .map((other, index) => (accountNumberOf(other) === accountNumberOf(fact) ? index : -1))
      .filter((index) => index >= 0);
    if (matchIndexes.length === 1) {
      const index = matchIndexes[0];
      numbered[index] = mergeNumberedHoldings(numbered[index], fact, prefer);
      continue;
    }
    if (matchIndexes.length > 1) {
      const amount = holdingBalance(fact) || holdingAmount(fact);
      const amountMatches = amount
        ? matchIndexes.filter((index) => (holdingBalance(numbered[index]) || holdingAmount(numbered[index])) === amount)
        : [];
      if (amountMatches.length === 1) {
        const index = amountMatches[0];
        numbered[index] = mergeNumberedHoldings(numbered[index], fact, prefer);
        continue;
      }
      if (amount && amountMatches.length > 1) continue;
      const unlabeledPeer = numbered.findIndex(
        (other) => accountNumberOf(other) === accountNumberOf(fact) && !holdingInstitution(other),
      );
      if (unlabeledPeer >= 0) {
        numbered[unlabeledPeer] = mergeNumberedHoldings(numbered[unlabeledPeer], fact, prefer);
        continue;
      }
      if (!amount && !holdingName(fact) && !holdingFeeEvidence(fact)) continue;
    }
    const unlabeledMatch = numbered.findIndex(
      (other) => accountNumberOf(other) === accountNumberOf(fact) && !holdingInstitution(other),
    );
    if (unlabeledMatch >= 0) {
      numbered[unlabeledMatch] = mergeNumberedHoldings(numbered[unlabeledMatch], fact, prefer);
      continue;
    }
    numbered.push(fact);
  }

  const looseCounts = new Map<string, number>();
  for (const fact of unnumbered) {
    if (!holdingName(fact)) continue;
    const key = `${fact.source}|${looseIdentity(fact)}`;
    looseCounts.set(key, (looseCounts.get(key) ?? 0) + 1);
  }

  const keptUnnumbered: AssessmentFactInput[] = [];
  const pairedSources = new Map<AssessmentFactInput, Set<string>>();
  for (const fact of unnumbered) {
    if (!holdingName(fact)) {
      keptUnnumbered.push(fact);
      continue;
    }
    const counterpart = keptUnnumbered.find((other) => {
      if (other.source === fact.source) return false;
      if (pairedSources.get(other)?.has(fact.source)) return false;
      if (exactIdentity(other) === exactIdentity(fact)) return true;
      if (looseIdentity(other) !== looseIdentity(fact)) return false;
      const thisCount = looseCounts.get(`${fact.source}|${looseIdentity(fact)}`) ?? 0;
      const otherCount = looseCounts.get(`${other.source}|${looseIdentity(other)}`) ?? 0;
      return thisCount === 1 && otherCount === 1;
    });
    if (counterpart) {
      const sources = pairedSources.get(counterpart) ?? new Set<string>();
      sources.add(fact.source);
      pairedSources.set(counterpart, sources);
      continue;
    }
    keptUnnumbered.push(fact);
  }

  return [...numbered, ...keptUnnumbered];
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

function policyTypeOf(fact: AssessmentFactInput): string {
  const raw = firstText(fact.value.type, fact.value.productType).toLowerCase();
  if (/חיים|life|ריסק/.test(raw)) return "life";
  if (/בריאות|health|סיעוד/.test(raw)) return "health";
  if (/רכב|car|חובה|מקיף/.test(raw)) return "car";
  if (/דירה|home|מבנה/.test(raw)) return "home";
  if (/פנסיה|pension/.test(raw)) return "pension";
  if (/גמל|השתלמות|gemel/.test(raw)) return "gemel";
  return raw || fact.factType;
}

export function buildCustomer360(clientId: string, facts: AssessmentFactInput[]): Customer360 {
  const policies = uniqueByAccount(facts.filter((f) => f.factType === "insurance_policy" && isHeld(f))).map((f) => f.value);
  const savings = uniqueByAccount(
    facts.filter((f) => (f.factType === "pension_account" || f.factType === "gemel_account") && isHeld(f)),
    "imported",
  );
  const pension = savings.filter((f) => f.factType === "pension_account").map((f) => f.value);
  const gemel = savings.filter((f) => f.factType === "gemel_account").map((f) => f.value);
  const investments = facts.filter((f) => f.factType === "investment").map((f) => f.value);

  const monthlyPremium = roundMoney(
    policies.reduce((s, p) => s + safeNumber(p.premium), 0),
  );
  const coverageAmount = roundMoney(
    policies.reduce((s, p) => s + safeNumber(p.coverageAmount), 0),
  );
  const pensionSavings = roundMoney(pension.reduce((s, p) => s + safeNumber(p.balance), 0));
  const gemelBalance = roundMoney(gemel.reduce((s, p) => s + safeNumber(p.balance), 0));
  const investmentValue = roundMoney(investments.reduce((s, p) => s + safeNumber(p.value ?? p.balance), 0));

  const institutions = Array.from(
    new Set(
      facts
        .map((f) => firstText(f.value.provider, f.value.company))
        .filter(Boolean),
    ),
  );

  return {
    clientId,
    factCount: policies.length + pension.length + gemel.length + investments.length,
    policies,
    pension,
    gemel,
    investments,
    totals: { monthlyPremium, coverageAmount, pensionSavings, gemelBalance, investmentValue },
    institutions,
    sources: Array.from(new Set(facts.map((f) => f.source))),
  };
}

export function assessCustomer(profile: Customer360, facts: AssessmentFactInput[]): {
  score: number;
  level: "low" | "medium" | "high";
  findings: AssessmentFindingInput[];
} {
  const findings: AssessmentFindingInput[] = [];
  let score = 0;

  if (profile.factCount === 0) {
    findings.push({
      severity: "high",
      category: "data_gap",
      title: "אין עובדות בתיק הלקוח",
      detail: "לא נמצאו פוליסות, ייבוא מסלקה או מסמכים שניתן להעריך.",
      evidence: { factCount: 0 },
      recommendation: "ייבא דוח מסלקה / הר הביטוח / גמל נט או צור פוליסות בתיק.",
    });
    return { score: 100, level: "high", findings };
  }

  const covered = new Set(
    facts
      .filter((f) => f.factType === "insurance_policy" && isHeld(f))
      .map(policyTypeOf),
  );
  for (const line of COVERAGE_LINES) {
    if (!covered.has(line)) {
      score += 12;
      findings.push({
        severity: "medium",
        category: "coverage_gap",
        title: `חסר כיסוי ${line}`,
        detail: `לא נמצאה פוליסת ${line} פעילה בעובדות המיובאות או בתיק הסוכנות.`,
        evidence: { missing: line, present: Array.from(covered) },
        recommendation: "בדוק מול הר הביטוח והשלם כיסוי לפי צורכי הלקוח.",
      });
    }
  }

  const pensionFacts = uniqueByAccount(
    facts.filter((f) => (f.factType === "pension_account" || policyTypeOf(f) === "pension") && isHeld(f)),
    "imported",
  );
  if (pensionFacts.length === 0) {
    score += 15;
    findings.push({
      severity: "high",
      category: "pension_gap",
      title: "לא נמצאו חשבונות פנסיה",
      detail: "אין עובדות מסלקה או פוליסות פנסיה בתיק.",
      evidence: { pensionAccounts: 0 },
      recommendation: "ייבא דוח מסלקה פנסיונית לפני מתן ייעוץ פנסיוני.",
    });
  }

  for (const fact of pensionFacts) {
    const fee = safeNumber(fact.value.managementFee);
    if (fee > 0.5) {
      score += 8;
      findings.push({
        severity: fee > 0.8 ? "high" : "medium",
        category: "management_fee",
        title: "דמי ניהול גבוהים בקרן פנסיה",
        detail: `דמי הניהול ב-${fact.label} הם ${fee}% לפי הנתון המיובא.`,
        evidence: { account: fact.label, managementFee: fee, source: fact.source },
        recommendation: "השווה מול ממוצע השוק ונהל משא ומתן או ניוד בהתאם לתקנון.",
      });
    }
  }

  const byType = new Map<string, AssessmentFactInput[]>();
  for (const fact of uniqueByAccount(facts.filter((f) => f.factType === "insurance_policy" && isHeld(f)))) {
    const key = policyTypeOf(fact);
    const list = byType.get(key) ?? [];
    list.push(fact);
    byType.set(key, list);
  }
  for (const [type, list] of byType) {
    if (list.length > 1 && (type === "health" || type === "life")) {
      score += 6;
      findings.push({
        severity: "low",
        category: "duplicate_cover",
        title: `כיסוי כפול ב${type}`,
        detail: `נמצאו ${list.length} רשומות מסוג ${type}.`,
        evidence: { type, labels: list.map((f) => f.label) },
        recommendation: "בדוק חפיפה מול שב\"ן ופוליסות קיימות לפני חידוש.",
      });
    }
  }

  const unmatched = facts.filter((f) => {
    const provider = firstText(f.value.provider, f.value.company);
    return provider && !matchInstitution(provider);
  });
  if (unmatched.length > 0) {
    score += 5;
    findings.push({
      severity: "low",
      category: "institution_match",
      title: "יצרן שלא זוהה במאגר המוסדי",
      detail: "חלק מהרשומות לא הותאמו לחברת ביטוח, פנסיה או השקעות מוכרת.",
      evidence: { labels: unmatched.map((f) => f.label), providers: unmatched.map((f) => firstText(f.value.provider, f.value.company)) },
      recommendation: "אמת את שם היצרן מול הרישיון ברשות שוק ההון.",
    });
  }

  const internalPolicies = uniqueByAccount(
    facts.filter((f) => f.source === "policy" && f.factType === "insurance_policy" && isHeld(f)),
  );
  const harPolicies = uniqueByAccount(
    facts.filter((f) => f.source === "har_bituach" && f.factType === "insurance_policy" && isHeld(f)),
  );
  if (internalPolicies.length > 0 && harPolicies.length > 0) {
    const harNumbers = new Set(harPolicies.map((f) => String(f.value.policyNumber ?? f.label)));
    const missingOnHar = internalPolicies.filter((f) => !harNumbers.has(String(f.value.policyNumber ?? f.label)));
    if (missingOnHar.length > 0) {
      score += 10;
      findings.push({
        severity: "medium",
        category: "reconciliation",
        title: "פער בין תיק הסוכנות להר הביטוח",
        detail: "פוליסות בתיק הפנימי לא הופיעו בייבוא הר הביטוח.",
        evidence: { policyNumbers: missingOnHar.map((f) => f.label) },
        recommendation: "רענן את הר הביטוח ובדוק סטטוס מול היצרן.",
      });
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = score >= 60 ? "high" : score >= 30 ? "medium" : "low";
  if (findings.length === 0) {
    findings.push({
      severity: "info",
      category: "ok",
      title: "לא נמצאו פערים מהותיים",
      detail: "ההערכה התבססה רק על עובדות שמורות בתיק.",
      evidence: { factCount: profile.factCount, totals: profile.totals },
    });
  }
  return { score, level, findings };
}

export function storedFindingPayload(finding: {
  severity: string;
  category: string;
  title: string;
  detail: string;
  evidence: unknown;
  recommendation?: string | null;
}): AssessmentFindingInput {
  const payload: AssessmentFindingInput = {
    severity: finding.severity as AssessmentFindingInput["severity"],
    category: finding.category,
    title: finding.title,
    detail: finding.detail,
    evidence: finding.evidence && typeof finding.evidence === "object" && !Array.isArray(finding.evidence)
      ? finding.evidence as Record<string, unknown>
      : {},
  };
  if (finding.recommendation) payload.recommendation = finding.recommendation;
  return payload;
}

export function storedAssessmentPayload(assessment: {
  summary: unknown;
  score: number;
  level: string;
  findings: Array<{
    id: string;
    severity: string;
    category: string;
    title: string;
    detail: string;
    evidence: unknown;
    recommendation?: string | null;
  }>;
}) {
  return {
    profile: assessment.summary,
    findings: [...assessment.findings]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((finding) => storedFindingPayload(finding)),
    score: assessment.score,
    level: assessment.level,
  };
}

export function assessmentIntegrity(payload: unknown): string {
  return sha256Hex(canonicalJson(payload));
}
