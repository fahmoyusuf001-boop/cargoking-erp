import { formatInvoiceMoney, type InvoiceCheck } from "@/lib/shipping-invoice";

export function InvoiceCheckBanner({
  check,
  proceeded,
  audience,
}: {
  check: InvoiceCheck;
  proceeded?: boolean;
  audience: "submit" | "accounts";
}) {
  const match = check.status === "MATCH";
  const title = match
    ? "Invoice matches the typed amount"
    : check.status === "UNREADABLE"
      ? "Shipping invoice could not be verified"
      : check.status === "DEPOSIT_UNCLEAR"
        ? "Container Deposit Charges could not be read reliably"
        : check.status === "CURRENCY_UNCLEAR"
          ? "Invoice currency could not be confirmed"
          : "Typed amount does not match the shipping invoice";
  return (
    <div className={`invoice-check ${match ? "match" : "warn"}`} role={match ? "status" : "alert"}>
      <p className="invoice-check-title">{title}</p>
      <p>{check.note}</p>
      {check.conversionNote ? <p>{check.conversionNote}</p> : null}
      <dl className="invoice-check-grid">
        <div><dt>Invoice total</dt><dd>{formatInvoiceMoney(check.invoiceTotal, check.invoiceCurrency || check.typedCurrency)}</dd></div>
        <div><dt>Container Deposit Charges</dt><dd>{check.depositStatus === "ABSENT" ? "None charged on invoice" : check.depositStatus === "UNCLEAR" ? "Could not be read reliably" : check.depositStatus === "EXCLUDED" ? `${formatInvoiceMoney(check.invoiceDeposit, check.invoiceCurrency || check.typedCurrency)} listed separately, not included` : formatInvoiceMoney(check.invoiceDeposit, check.invoiceCurrency || check.typedCurrency)}</dd></div>
        <div><dt>Expected amount</dt><dd>{formatInvoiceMoney(check.expected, check.typedCurrency)}</dd></div>
        <div><dt>Typed amount</dt><dd>{formatInvoiceMoney(check.typedAmount, check.typedCurrency)}</dd></div>
        <div><dt>Difference</dt><dd>{check.difference == null ? "—" : formatInvoiceMoney(Math.abs(check.difference), check.typedCurrency)}</dd></div>
      </dl>
      {proceeded ? <p>Delivery Order proceeded anyway. Accounts should review this warning before approval.</p> : null}
      {audience === "submit" && !match ? <p>Correct the amount, replace the invoice, or proceed anyway. Accounts will see this warning.</p> : null}
      {audience === "accounts" && !match ? <p>Check the invoice before approving this payment.</p> : null}
    </div>
  );
}
