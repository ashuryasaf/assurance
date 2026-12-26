import Papa from "papaparse";
import { parseSpreadsheetRows, rowsToCsv } from "@/lib/uploads/spreadsheet";
import { matchInstitution } from "@/lib/institutions/catalog";
import { asIsraeliId } from "@/lib/identity/israeli-id";
import { roundMoney, safeNumber } from "@/lib/integrity/hash";
import type { AssessmentFactInput, FactSource } from "./types";
import type { GamalNetData, HarBituachData, MaslakaData } from "@/lib/types";

const FIELD_MAP: Record<string, string> = {
  "תעודת זהות": "idNumber",
  "ת.ז": "idNumber",
  id_number: "idNumber",
  idNumber: "idNumber",
  tz: "idNumber",
  teudatZehut: "idNumber",
  teudatzehut: "idNumber",
  customerId: "idNumber",
  customerid: "idNumber",
  "מספר פוליסה": "policyNumber",
  "מספר חשבון": "accountNumber",
  "מספר פוליסה/חשבון": "policyNumber",
  policy_number: "policyNumber",
  account_number: "accountNumber",
  חברה: "provider",
  יצרן: "provider",
  "שם יצרן": "provider",
  "גוף מוסדי": "provider",
  provider: "provider",
  company: "provider",
  "סוג מוצר": "productType",
  "סוג ביטוח": "productType",
  product_type: "productType",
  type: "productType",
  "שם מוצר": "productName",
  "שם קרן": "productName",
  fundName: "productName",
  accountName: "accountName",
  account_name: "accountName",
  "שם חשבון": "accountName",
  סטטוס: "status",
  status: "status",
  פרמיה: "premium",
  "פרמיה חודשית": "premium",
  premium: "premium",
  יתרה: "balance",
  צבירה: "balance",
  "סה\"כ צבירה": "balance",
  "סך צבירה": "balance",
  balance: "balance",
  "דמי ניהול": "managementFee",
  management_fee: "managementFee",
  managementFee: "managementFee",
  "מסלול השקעה": "investmentTrack",
  investmentTrack: "investmentTrack",
  כיסוי: "coverageAmount",
  "סכום ביטוח": "coverageAmount",
  coverage: "coverageAmount",
  "תאריך התחלה": "startDate",
  startDate: "startDate",
  "תאריך סיום": "endDate",
  endDate: "endDate",
  "הפקדה חודשית": "monthlyContribution",
  monthlyContribution: "monthlyContribution",
};

function mapHeader(header: string): string {
  const trimmed = header.trim();
  return FIELD_MAP[trimmed] ?? FIELD_MAP[trimmed.toLowerCase()] ?? trimmed;
}

const ID_KEYS = new Set(["idnumber", "id_number", "customerid", "tz", "teudatzehut", "תעודת זהות", "ת.ז"]);

export function collectEmbeddedIsraeliIds(raw: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          visit(JSON.parse(trimmed));
        } catch {
          // Fall through to tabular parsing when the text is not JSON.
        }
      }
      if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
        const parsed = Papa.parse<Record<string, unknown>>(trimmed, { header: true, skipEmptyLines: true });
        visit(parsed.data ?? []);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const obj = asRecord(value);
    if (!obj) return;
    for (const [key, child] of Object.entries(obj)) {
      if (ID_KEYS.has(key.trim().toLowerCase()) || ID_KEYS.has(key.trim())) {
        const id = asIsraeliId(String(child ?? ""));
        if (id) found.add(id);
      } else if (child && typeof child === "object") {
        visit(child);
      }
    }
  };
  visit(raw);
  return Array.from(found);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function factFromRow(
  row: Record<string, unknown>,
  source: FactSource,
  sourceRef?: string,
  rowIndex = 0,
): AssessmentFactInput | null {
  const provider = firstText(row.provider, row.company, row.fundName, row.accountName);
  const policyNumber = firstText(row.policyNumber, row.accountNumber);
  const productType = firstText(row.productType, row.type);
  const productName = firstText(row.productName, row.fundName, row.accountName);
  if (!provider && !policyNumber && !productType && !productName && row.balance == null && row.premium == null) {
    return null;
  }
  const matched = matchInstitution(provider);
  const factType =
    source === "gamal_net" || /גמל|השתלמות|gemel|hishtalmut/i.test(productType)
      ? "gemel_account"
      : source === "maslaka" || /פנסיה|pension/i.test(productType)
        ? "pension_account"
        : "insurance_policy";

  return {
    source,
    factType,
    label: policyNumber || `${productName || productType || "row"}:${rowIndex}`,
    sourceRef: sourceRef ? `${sourceRef}:${rowIndex}` : String(rowIndex),
    value: {
      ...row,
      fundName: firstText(row.fundName, row.productName, row.accountName),
      accountName: firstText(row.accountName, row.productName, row.fundName),
      productName,
      idNumber: asIsraeliId(String(row.idNumber ?? row.customerId ?? row.tz ?? row.teudatZehut ?? "")) ?? undefined,
      provider: matched?.nameHe ?? provider,
      institutionCode: matched?.code ?? null,
      premium: row.premium != null ? roundMoney(safeNumber(row.premium)) : undefined,
      balance: row.balance != null ? roundMoney(safeNumber(row.balance)) : undefined,
      managementFee: row.managementFee != null ? safeNumber(row.managementFee) : undefined,
      coverageAmount: row.coverageAmount != null ? roundMoney(safeNumber(row.coverageAmount)) : undefined,
      monthlyContribution: row.monthlyContribution != null ? roundMoney(safeNumber(row.monthlyContribution)) : undefined,
    },
  };
}

export function factsFromMaslaka(data: MaslakaData, sourceRef?: string): AssessmentFactInput[] {
  return (data.pensionFunds ?? []).map((fund, index) => ({
    source: "maslaka" as const,
    factType: "pension_account" as const,
    label: fund.accountNumber || `${fund.fundName}:${index}`,
    sourceRef: sourceRef ? `${sourceRef}:${index}` : String(index),
    value: {
      ...fund,
      provider: matchInstitution(fund.provider)?.nameHe ?? fund.provider,
      institutionCode: matchInstitution(fund.provider)?.code ?? null,
    },
  }));
}

export function factsFromHarBituach(data: HarBituachData, sourceRef?: string): AssessmentFactInput[] {
  return (data.policies ?? []).map((policy, index) => ({
    source: "har_bituach" as const,
    factType: "insurance_policy" as const,
    label: policy.policyNumber || `policy:${index}`,
    sourceRef: sourceRef ? `${sourceRef}:${index}` : String(index),
    value: {
      ...policy,
      provider: matchInstitution(policy.company)?.nameHe ?? policy.company,
      institutionCode: matchInstitution(policy.company)?.code ?? null,
    },
  }));
}

export function factsFromGamalNet(data: GamalNetData, sourceRef?: string): AssessmentFactInput[] {
  return (data.accounts ?? []).map((account, index) => ({
    source: "gamal_net" as const,
    factType: "gemel_account" as const,
    label: `${firstText(account.accountName) || "account"}:${index}`,
    sourceRef: sourceRef ? `${sourceRef}:${index}` : String(index),
    value: {
      ...account,
      provider: matchInstitution(account.provider)?.nameHe ?? account.provider,
      institutionCode: matchInstitution(account.provider)?.code ?? null,
    },
  }));
}

export function parseRegulatoryPayload(
  raw: unknown,
  source: FactSource,
  sourceRef?: string,
): { facts: AssessmentFactInput[]; snapshot: MaslakaData | HarBituachData | GamalNetData | null } {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      return parseRegulatoryPayload(JSON.parse(trimmed), source, sourceRef);
    }
    return parseTabular(trimmed, source, sourceRef);
  }

  const obj = asRecord(raw);
  if (obj) {
    if (Array.isArray(obj.pensionFunds) && (source === "maslaka" || source === "mislaka_api")) {
      const snapshot = normalizeMaslaka(raw as MaslakaData);
      return { facts: factsFromMaslaka(snapshot, sourceRef), snapshot };
    }
    if (Array.isArray(obj.policies) && source === "har_bituach") {
      const snapshot = normalizeHarBituach(raw as HarBituachData);
      return { facts: factsFromHarBituach(snapshot, sourceRef), snapshot };
    }
    if (Array.isArray(obj.accounts) && source === "gamal_net") {
      const snapshot = normalizeGamalNet(raw as GamalNetData);
      return { facts: factsFromGamalNet(snapshot, sourceRef), snapshot };
    }
    if (
      Array.isArray(obj.rows) ||
      Array.isArray(obj.records) ||
      Array.isArray(obj.policies) ||
      Array.isArray(obj.pensionFunds) ||
      Array.isArray(obj.accounts)
    ) {
      const rows = (obj.rows ?? obj.records ?? obj.policies ?? obj.pensionFunds ?? obj.accounts) as unknown[];
      const facts = rows
        .map((row) => asRecord(row))
        .filter((row): row is Record<string, unknown> => !!row)
        .map((row, index) => factFromRow(normaliseRow(row), source, sourceRef, index))
        .filter((f): f is AssessmentFactInput => !!f);
      return { facts, snapshot: snapshotFromFacts(facts, source) };
    }
  }

  if (Array.isArray(raw)) {
    const facts = raw
      .map((row) => asRecord(row))
      .filter((row): row is Record<string, unknown> => !!row)
      .map((row, index) => factFromRow(normaliseRow(row), source, sourceRef, index))
      .filter((f): f is AssessmentFactInput => !!f);
    return { facts, snapshot: snapshotFromFacts(facts, source) };
  }

  return { facts: [], snapshot: null };
}

function normaliseRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const mapped = mapHeader(k);
    if (firstText(out[mapped]) && !firstText(v)) continue;
    out[mapped] = v;
  }
  return out;
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

function moneyTotal(value: unknown, fallback: number): number {
  if (value == null || value === "") return roundMoney(fallback);
  return roundMoney(safeNumber(value, fallback));
}

function firstAmount(...values: unknown[]): number {
  for (const value of values) {
    if (value == null || value === "") continue;
    const amount = safeNumber(value, Number.NaN);
    if (Number.isFinite(amount)) return amount;
  }
  return 0;
}

function gemelType(value: unknown): "gemel" | "hishtalmut" | "kranot" {
  const raw = String(value ?? "").trim().toLowerCase();
  if (/השתלמות|hishtalmut/.test(raw)) return "hishtalmut";
  if (/קרנות|קרן נאמנות|kranot/.test(raw)) return "kranot";
  return "gemel";
}

function normalizeMaslaka(data: MaslakaData): MaslakaData {
  const pensionFunds = (data.pensionFunds ?? []).map((fund) => ({
    ...fund,
    fundName: firstText(fund.fundName),
    provider: firstText(fund.provider, (fund as { company?: unknown }).company),
    accountNumber: firstText(fund.accountNumber),
    balance: roundMoney(safeNumber(fund.balance)),
    monthlyContribution: roundMoney(safeNumber(fund.monthlyContribution)),
    employerContribution: roundMoney(safeNumber(fund.employerContribution)),
    managementFee: safeNumber(fund.managementFee),
    investmentTrack: String(fund.investmentTrack ?? ""),
    returns: Array.isArray(fund.returns) ? fund.returns : [],
  }));
  const rowSum = pensionFunds.reduce((sum, fund) => sum + fund.balance, 0);
  return {
    pensionFunds,
    totalSavings: moneyTotal(data.totalSavings, rowSum),
    lastUpdate: data.lastUpdate || new Date().toISOString().slice(0, 10),
  };
}

function normalizeHarBituach(data: HarBituachData): HarBituachData {
  const policies = (data.policies ?? []).map((policy) => ({
    ...policy,
    policyNumber: firstText(policy.policyNumber),
    company: firstText(policy.company, (policy as { provider?: unknown }).provider),
    type: firstText(policy.type, (policy as { productType?: unknown }).productType),
    status: String(policy.status ?? ""),
    premium: roundMoney(safeNumber(policy.premium)),
    startDate: String(policy.startDate ?? ""),
    endDate: String(policy.endDate ?? ""),
    coverageDetails: String(policy.coverageDetails ?? ""),
  }));
  const rowSum = policies.reduce((sum, policy) => sum + policy.premium, 0);
  return {
    policies,
    totalPremium: moneyTotal(data.totalPremium, rowSum),
    lastUpdate: data.lastUpdate || new Date().toISOString().slice(0, 10),
  };
}

function normalizeGamalNet(data: GamalNetData): GamalNetData {
  const accounts = (data.accounts ?? []).map((account) => ({
    ...account,
    accountName: firstText(account.accountName),
    provider: firstText(account.provider, (account as { company?: unknown }).company),
    type: gemelType(account.type),
    balance: roundMoney(safeNumber(account.balance)),
    deposits: roundMoney(firstAmount(account.deposits, (account as { monthlyContribution?: unknown }).monthlyContribution)),
    managementFee: safeNumber(account.managementFee),
    returns: safeNumber(account.returns),
  }));
  const rowSum = accounts.reduce((sum, account) => sum + account.balance, 0);
  return {
    accounts,
    totalBalance: moneyTotal(data.totalBalance, rowSum),
    lastUpdate: data.lastUpdate || new Date().toISOString().slice(0, 10),
  };
}

export async function parseRegulatoryFile(
  buffer: Buffer,
  filename: string,
  source: FactSource,
  sourceRef?: string,
) {
  if (filename.toLowerCase().endsWith(".xlsx")) {
    const rows = await parseSpreadsheetRows(buffer, filename);
    return parseRegulatoryPayload(rowsToCsv(rows), source, sourceRef);
  }
  return parseRegulatoryPayload(buffer.toString("utf8"), source, sourceRef);
}

function parseTabular(text: string, source: FactSource, sourceRef?: string) {
  const parsed = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true });
  const facts = (parsed.data ?? [])
    .map((row, index) => factFromRow(normaliseRow(row), source, sourceRef, index))
    .filter((f): f is AssessmentFactInput => !!f);
  return { facts, snapshot: snapshotFromFacts(facts, source) };
}

export function snapshotFromFacts(
  facts: AssessmentFactInput[],
  source: FactSource,
): MaslakaData | HarBituachData | GamalNetData | null {
  const today = new Date().toISOString().slice(0, 10);
  if (source === "maslaka" || source === "mislaka_api") {
    const pensionFunds = facts
      .filter((f) => f.factType === "pension_account" || f.source === "maslaka" || f.source === "mislaka_api")
      .map((f) => ({
        fundName: firstText(f.value.fundName, f.value.productName, f.value.accountName),
        provider: firstText(f.value.provider, f.value.company),
        accountNumber: firstText(f.value.accountNumber, f.value.policyNumber),
        balance: roundMoney(safeNumber(f.value.balance)),
        monthlyContribution: roundMoney(safeNumber(f.value.monthlyContribution)),
        employerContribution: roundMoney(safeNumber(f.value.employerContribution)),
        managementFee: safeNumber(f.value.managementFee),
        investmentTrack: String(f.value.investmentTrack ?? ""),
        returns: Array.isArray(f.value.returns) ? (f.value.returns as { year: number; percentage: number }[]) : [],
      }));
    return {
      pensionFunds,
      totalSavings: roundMoney(pensionFunds.reduce((s, f) => s + f.balance, 0)),
      lastUpdate: today,
    };
  }
  if (source === "har_bituach") {
    const policies = facts.map((f) => ({
      policyNumber: firstText(f.value.policyNumber, f.value.accountNumber),
      company: firstText(f.value.company, f.value.provider),
      type: firstText(f.value.type, f.value.productType),
      status: String(f.value.status ?? ""),
      premium: roundMoney(safeNumber(f.value.premium)),
      startDate: String(f.value.startDate ?? ""),
      endDate: String(f.value.endDate ?? ""),
      coverageDetails: String(f.value.coverageDetails ?? f.value.coverageAmount ?? ""),
    }));
    return {
      policies,
      totalPremium: roundMoney(policies.reduce((s, p) => s + p.premium, 0)),
      lastUpdate: today,
    };
  }
  if (source === "gamal_net") {
    const accounts = facts.map((f) => ({
      accountName: firstText(f.value.accountName, f.value.productName, f.value.fundName),
      provider: firstText(f.value.provider, f.value.company),
      type: gemelType(firstText(f.value.type, f.value.productType)),
      balance: roundMoney(safeNumber(f.value.balance)),
      deposits: roundMoney(firstAmount(f.value.deposits, f.value.monthlyContribution)),
      managementFee: safeNumber(f.value.managementFee),
      returns: safeNumber(f.value.returns),
    }));
    return {
      accounts,
      totalBalance: roundMoney(accounts.reduce((s, a) => s + a.balance, 0)),
      lastUpdate: today,
    };
  }
  return null;
}
