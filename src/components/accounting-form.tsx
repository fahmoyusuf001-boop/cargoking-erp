"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { UploadSlot } from "@/components/upload-slot";
import { ACCOUNTING_FIELDS, accountingBreakdown, amountOrZero, invoiceSlot, isNairobi, type AccountingDraft, type InvoiceFile, type MoneyCurrency } from "@/lib/office";

export function AccountingForm({
  id,
  cargoType,
  fxRate,
  initial,
  invoices,
}: {
  id: string;
  cargoType: "CONTAINERIZED" | "LOOSE";
  fxRate: number;
  initial: AccountingDraft;
  invoices: InvoiceFile[];
}) {
  const router = useRouter();
  const [shippingCurrency, setShippingCurrency] = useState<MoneyCurrency>(initial.shippingCurrency);
  const [destination, setDestination] = useState(initial.destination || "NAIROBI");
  const [other, setOther] = useState(initial.other.length ? initial.other.map((line) => ({ description: line.description, amount: String(line.amount) })) : [{ description: "", amount: "" }]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState(initial);

  const live = useMemo(() => accountingBreakdown({ ...preview, shippingCurrency, destination, other: other.map((line) => ({ description: line.description, amount: amountOrZero(line.amount) })), fxRate }), [preview, shippingCurrency, destination, other, fxRate]);
  const outside = !isNairobi(destination);

  return (
    <form
      className="grid"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = {
          portCfs: form.get("portCfs"),
          shippingAmount: form.get("shippingAmount"),
          shippingCurrency,
          kraFacilitation: form.get("kraFacilitation"),
          operations: form.get("operations"),
          transportation: form.get("transportation"),
          destination,
          extraTransport: outside ? form.get("extraTransport") : 0,
          other: other.map((line) => ({ description: line.description, amount: line.amount })),
        };
        setPending(true);
        setError("");
        const response = await fetch(`/api/accounting/${id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json()) as { error?: string; totalKsh?: number };
        setPending(false);
        if (!response.ok) {
          setError(payload.error || "Could not save");
          return;
        }
        router.push("/accounting?ok=Saved");
        router.refresh();
      }}
      onChange={(event) => {
        const form = event.currentTarget;
        setPreview({
          cargoType,
          portCfs: amountOrZero(new FormData(form).get("portCfs")),
          shippingAmount: amountOrZero(new FormData(form).get("shippingAmount")),
          shippingCurrency,
          kraFacilitation: amountOrZero(new FormData(form).get("kraFacilitation")),
          operations: amountOrZero(new FormData(form).get("operations")),
          transportation: amountOrZero(new FormData(form).get("transportation")),
          destination,
          extraTransport: amountOrZero(new FormData(form).get("extraTransport")),
          other: other.map((line) => ({ description: line.description, amount: amountOrZero(line.amount) })),
          fxRate,
        });
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      <p className="muted">Empty amounts are saved as 0. USD is converted at 1 USD = {fxRate} KSH. The total is in KSH.</p>
      {ACCOUNTING_FIELDS.filter((field) => field.requiresAttachment).map((field) => {
        const amount = field.key === "shipping" ? (preview.shippingAmount || 0) : preview.portCfs;
        const versions = invoices.filter((file) => file.fieldKey === field.key);
        const current = versions.some((file) => !file.superseded);
        const required = amount > 0 && !current;
        return (
          <section key={field.key} className={required ? "section invoice-missing" : "section"} id={`invoice-${field.key}`}>
            <label className="field">
              {field.label}
              {field.requiredWhenLoose && cargoType === "LOOSE" ? " (required)" : ""}
              <input name={field.key === "shipping" ? "shippingAmount" : field.key} inputMode="decimal" defaultValue={String(field.key === "shipping" ? initial.shippingAmount : initial.portCfs)} />
            </label>
            {field.currency ? (
              <label className="field">Currency
                <select value={shippingCurrency} onChange={(event) => setShippingCurrency(event.target.value as MoneyCurrency)}>
                  <option value="KSH">KSH</option>
                  <option value="USD">USD</option>
                </select>
              </label>
            ) : null}
            {field.key === "shipping" && shippingCurrency === "USD" ? <p>USD {preview.shippingAmount || initial.shippingAmount} = KSH {live.shippingKsh.toLocaleString("en-KE")}</p> : null}
            <UploadSlot blId={id} slot={invoiceSlot(field.key)} label="Invoice (PDF or photo)" back={`/accounting/${id}`} />
            {required ? <p className="flash bad">Invoice required</p> : null}
            {versions.map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                <a href={`/api/attachments/${file.id}`}>{file.fileName}</a>
                <span>v{file.version} · {file.uploadedBy} · {file.uploadedAt.slice(0, 16).replace("T", " ")}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
          </section>
        );
      })}
      <div className="form-grid">
        {ACCOUNTING_FIELDS.filter((field) => !field.requiresAttachment).map((field) => (
          <label className="field" key={field.key}>
            {field.label}
            <input name={field.key} inputMode="decimal" defaultValue={String(initial[field.key as "kraFacilitation"] ?? 0)} />
          </label>
        ))}
        <label className="field">DESTINATION
          <input name="destination" value={destination} onChange={(event) => setDestination(event.target.value.toUpperCase())} />
        </label>
        {outside ? (
          <label className="field">EXTRA TRANSPORT (required)
            <input name="extraTransport" inputMode="decimal" defaultValue={String(initial.extraTransport || "")} />
          </label>
        ) : null}
      </div>
      <section>
        <h2>Other charges</h2>
        {other.map((line, index) => (
          <div className="form-grid" key={index}>
            <label className="field">What it is for
              <input
                value={line.description}
                onChange={(event) => setOther((current) => current.map((item, i) => (i === index ? { ...item, description: event.target.value } : item)))}
              />
            </label>
            <label className="field">Amount (KSH)
              <input
                inputMode="decimal"
                value={line.amount}
                onChange={(event) => setOther((current) => current.map((item, i) => (i === index ? { ...item, amount: event.target.value } : item)))}
              />
            </label>
          </div>
        ))}
        <button className="btn secondary" type="button" onClick={() => setOther((current) => [...current, { description: "", amount: "" }])}>
          Add another charge
        </button>
      </section>
      <p className="stamp">TOTAL AMOUNT KSH {live.totalKsh.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</p>
      <button className="btn" disabled={pending} type="submit">{pending ? "Saving" : "Save accounting"}</button>
    </form>
  );
}
