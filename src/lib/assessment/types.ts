export type FactSource =
  | "policy"
  | "document"
  | "maslaka"
  | "har_bituach"
  | "gamal_net"
  | "mislaka_api"
  | "crm"
  | "investment"
  | "billing"
  | "manual";

export type FactType =
  | "identity"
  | "insurance_policy"
  | "pension_account"
  | "gemel_account"
  | "investment"
  | "premium"
  | "coverage"
  | "management_fee"
  | "savings_balance"
  | "billing";

export type AssessmentFactInput = {
  source: FactSource;
  factType: FactType;
  label: string;
  value: Record<string, unknown>;
  sourceRef?: string;
  sha256?: string;
};

export type FindingSeverity = "info" | "low" | "medium" | "high";

export type AssessmentFindingInput = {
  severity: FindingSeverity;
  category: string;
  title: string;
  detail: string;
  evidence: Record<string, unknown>;
  recommendation?: string;
};

export type Customer360 = {
  clientId: string;
  factCount: number;
  policies: Record<string, unknown>[];
  pension: Record<string, unknown>[];
  gemel: Record<string, unknown>[];
  investments: Record<string, unknown>[];
  totals: {
    monthlyPremium: number;
    coverageAmount: number;
    pensionSavings: number;
    gemelBalance: number;
    investmentValue: number;
  };
  institutions: string[];
  sources: string[];
};
