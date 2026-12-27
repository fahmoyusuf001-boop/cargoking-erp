import { prisma } from "@/lib/prisma";
import { doInvoiceSlot, type MoneyCurrency } from "@/lib/office";
import {
  compareShippingInvoice,
  invoiceCheckNeedsAck,
  officeCurrency,
  parseShippingInvoiceText,
  type InvoiceCheck,
} from "@/lib/shipping-invoice";
import { extractShippingInvoiceText } from "@/server/shipping-invoice-extract";
import { getSettings } from "@/server/queries";
import { OfficeError } from "@/server/office-store";

export class InvoiceCheckHold extends OfficeError {
  constructor(readonly check: InvoiceCheck) {
    super(check.note || "The shipping invoice does not match the typed amount.", 409);
  }
}

async function currentInvoiceFile(blId: string) {
  return prisma.attachment.findFirst({
    where: { blId, slotKey: doInvoiceSlot(), superseded: false, missingNote: null },
    include: { storedFile: true },
    orderBy: { version: "desc" },
  });
}

export async function checkShippingInvoice(input: {
  blId: string;
  amount: number;
  currency: MoneyCurrency;
}): Promise<InvoiceCheck> {
  const settings = await getSettings();
  const file = await currentInvoiceFile(input.blId);
  if (!file?.storedFile) {
    return compareShippingInvoice({
      parsed: { readable: false, textLength: 0, total: null, currency: null, currenciesFound: [], deposit: null, depositStatus: "UNCLEAR", depositIncluded: false, invoiceCount: 0, note: "Invoice required" },
      typedAmount: input.amount,
      typedCurrency: officeCurrency(input.currency),
      fxRate: settings.usdToKsh,
    });
  }
  const extracted = await extractShippingInvoiceText({
    bytes: Buffer.from(file.storedFile.bytes),
    mimeType: file.storedFile.mimeType || file.mimeType,
    fileName: file.fileName,
  });
  const parsed = extracted.readable
    ? parseShippingInvoiceText(extracted.text, officeCurrency(input.currency))
    : { readable: false, textLength: 0, total: null, currency: null, currenciesFound: [], deposit: null, depositStatus: "UNCLEAR" as const, depositIncluded: false, invoiceCount: 0, note: "The shipping invoice could not be read." };
  if (extracted.readable && !parsed.readable) parsed.note = parsed.note || "The shipping invoice could not be verified.";
  return compareShippingInvoice({
    parsed,
    typedAmount: input.amount,
    typedCurrency: officeCurrency(input.currency),
    fxRate: settings.usdToKsh,
    fileId: file.id,
    fileName: file.fileName,
  });
}

export function invoiceCheckData(check: InvoiceCheck, actorId: string, proceedAnyway: boolean) {
  return {
    invoiceCheckStatus: check.status,
    invoiceTotal: check.invoiceTotal,
    invoiceDeposit: check.invoiceDeposit,
    invoiceDepositStatus: check.depositStatus,
    invoiceExpected: check.expected,
    invoiceCurrency: check.invoiceCurrency,
    invoiceTypedAmount: check.typedAmount,
    invoiceTypedCurrency: check.typedCurrency,
    invoiceDifference: check.difference,
    invoiceCheckNote: [check.note, check.conversionNote].filter(Boolean).join(" "),
    invoiceCheckedFileId: check.fileId || null,
    invoiceFxRate: check.fxRate,
    invoiceConversionNote: check.conversionNote,
    invoiceProceedAnyway: proceedAnyway && check.flagged,
    invoiceProceedById: proceedAnyway && check.flagged ? actorId : null,
    invoiceProceedAt: proceedAnyway && check.flagged ? new Date() : null,
    invoiceAckById: null,
    invoiceAckAt: null,
  };
}

export async function requireInvoiceCheck(input: {
  blId: string;
  amount: number;
  currency: MoneyCurrency;
  proceedAnyway: boolean;
}): Promise<InvoiceCheck> {
  const check = await checkShippingInvoice(input);
  if (check.flagged && !input.proceedAnyway) throw new InvoiceCheckHold(check);
  return check;
}

export function paymentNeedsInvoiceAck(payment: { kind: string; invoiceCheckStatus?: string | null }): boolean {
  return payment.kind === "DO" && invoiceCheckNeedsAck(payment.invoiceCheckStatus);
}
