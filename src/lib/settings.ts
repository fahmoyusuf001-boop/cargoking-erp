import type { VatBase } from "./money";

export type AppSettings = {
  tax: {
    importDutyDefault: number;
    exciseDefault: number;
    idfRate: number;
    rdlRate: number;
    vatRate: number;
    vatBase: VatBase;
    vatOnFees: boolean;
  };
  freeDaysDefault: number;
  entryDeadlineDays: number;
  guaranteeAmberDays: number;
  guaranteeRedDays: number;
  stuckStageDays: number;
  paidRequiresProof: boolean;
  fxRate: number;
  facilitationApprovalLimitKes: number;
  paymentApprovalLimitKes: number;
  facilitationDefaultBilled: boolean;
  facilitationBillLabel: string;
  invoicePrefix: string;
  statementShowPayments: boolean;
  loosePricingBasis: "PER_TONNE" | "PER_UNIT" | "PER_TRUCK";
  ownTrucksCfsOnly: boolean;
  detentionFreeDays: number;
  detentionDailyRateKes: number;
  emptyDropDays: number;
  usdToKsh: number;
  usdRateOn?: string;
  reeferPlugUsd: number | null;
};

export const DEFAULT_SETTINGS: AppSettings = {
  tax: {
    importDutyDefault: 0.25,
    exciseDefault: 0,
    idfRate: 0.035,
    rdlRate: 0.02,
    vatRate: 0.16,
    vatBase: "CIF_DUTY_EXCISE",
    vatOnFees: true,
  },
  freeDaysDefault: 4,
  entryDeadlineDays: 2,
  guaranteeAmberDays: 5,
  guaranteeRedDays: 2,
  stuckStageDays: 2,
  paidRequiresProof: true,
  fxRate: 129,
  facilitationApprovalLimitKes: 5000,
  paymentApprovalLimitKes: 2_000_000,
  facilitationDefaultBilled: false,
  facilitationBillLabel: "PORT TIP",
  invoicePrefix: "CK-INV",
  statementShowPayments: true,
  loosePricingBasis: "PER_TONNE",
  ownTrucksCfsOnly: true,
  detentionFreeDays: 7,
  detentionDailyRateKes: 0,
  emptyDropDays: 7,
  usdToKsh: 135,
  reeferPlugUsd: null,
};

export function mergeSettings(value: unknown): AppSettings {
  if (!value || typeof value !== "object") return structuredClone(DEFAULT_SETTINGS);
  const raw = value as Partial<AppSettings> & { tax?: Partial<AppSettings["tax"]> };
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    tax: { ...DEFAULT_SETTINGS.tax, ...(raw.tax ?? {}) },
    reeferPlugUsd: typeof raw.reeferPlugUsd === "number" && raw.reeferPlugUsd > 0 ? raw.reeferPlugUsd : null,
  };
}
