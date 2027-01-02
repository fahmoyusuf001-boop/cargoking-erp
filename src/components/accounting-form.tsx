"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DocLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { formatNairobiStamp } from "@/lib/dates";
import { DestinationCombo } from "@/components/destination-combo";
import { ACCOUNTING_FIELDS, accountingBreakdown, amountOrZero, destinationChoiceIssue, invoiceSlot, isNairobi, statementContainerCount, transportTotal, type AccountingDraft, type InvoiceFile, type MoneyCurrency } from "@/lib/office";

export function AccountingForm({
  id,
  cargoType,
  fxRate,
  initial,
  invoices,
  shippingLocked = false,
  entryNumber = "",
  gateInDate = "",
  billed = [],
  locked = false,
  destinations = [],
}: {
  id: string;
  cargoType: "CONTAINERIZED" | "LOOSE";
  fxRate: number;
  initial: AccountingDraft;
  invoices: InvoiceFile[];
  shippingLocked?: boolean;
  entryNumber?: string;
  gateInDate?: string;
  billed?: { label: string; ksh: number }[];
  locked?: boolean;
  destinations?: string[];
}) {
  const router = useRouter();
  const [shippingCurrency, setShippingCurrency] = useState<MoneyCurrency>(initial.shippingCurrency);
  const [destination, setDestination] = useState(initial.destination || "NAIROBI");
  const containerCount = statementContainerCount(initial.containerCount);
  const [perContainer, setPerContainer] = useState(String(initial.transportPerContainer ?? ""));
  const [other, setOther] = useState(initial.other.length ? initial.other.map((line) => ({ description: line.description, amount: String(line.amount) })) : [{ description: "", amount: "" }]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState(initial);

  const live = useMemo(() => accountingBreakdown({ ...preview, shippingCurrency, destination, transportPerContainer: amountOrZero(perContainer), containerCount, transportation: transportTotal(amountOrZero(perContainer), containerCount), other: other.map((line) => ({ description: line.description, amount: amountOrZero(line.amount) })), fxRate }), [preview, shippingCurrency, destination, other, fxRate, perContainer, containerCount]);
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
          transportation: transportTotal(amountOrZero(perContainer), containerCount),
          transportPerContainer: amountOrZero(perContainer),
          containerCount,
          destination,
          extraTransport: outside ? form.get("extraTransport") : 0,
          other: other.map((line) => ({ description: line.description, amount: line.amount })),
          entryNumber: form.get("entryNumber"),
        };
        const townProblem = destinationChoiceIssue(destination, destinations, initial.destination);
        if (townProblem) {
          setError(townProblem);
          return;
        }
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
        router.push("/accounting?tab=statements&ok=Saved");
        router.refresh();
      }}
      onChange={(event) => {
        const form = event.currentTarget;
        setPreview({
          cargoType,
          portCfs: amountOrZero(new FormData(form).get("portCfs")),
          shippingAmount: shippingLocked ? initial.shippingAmount : amountOrZero(new FormData(form).get("shippingAmount")),
          shippingCurrency,
          kraFacilitation: amountOrZero(new FormData(form).get("kraFacilitation")),
          operations: amountOrZero(new FormData(form).get("operations")),
          transportation: transportTotal(amountOrZero(perContainer), containerCount),
          transportPerContainer: amountOrZero(perContainer),
          containerCount,
          destination,
          extraTransport: amountOrZero(new FormData(form).get("extraTransport")),
          other: other.map((line) => ({ description: line.description, amount: amountOrZero(line.amount) })),
          fxRate,
        });
      }}
    >
      {error ? <p className="flash bad">{error}</p> : null}
      {locked ? <p className="flash bad">This month is locked. Only an admin can change it.</p> : null}
      <p className="muted">Gate in {gateInDate || "—"}. Shipping comes from the approved DO payment. Port/CFS amount and its invoice are required. USD converts at 1 USD = {fxRate} KSH.</p>
      <p>Entry number {entryNumber || "—"} · recorded in Updates</p>
      {ACCOUNTING_FIELDS.filter((field) => field.requiresAttachment && !(shippingLocked && field.key === "shipping")).map((field) => {
        const amount = field.key === "shipping" ? (preview.shippingAmount || 0) : preview.portCfs;
        const versions = invoices.filter((file) => file.fieldKey === field.key);
        const current = versions.some((file) => !file.superseded);
        const required = field.key === "portCfs" ? !current || !(amount > 0) : amount > 0 && !current;
        return (
          <section key={field.key} className={required ? "section invoice-missing" : "section"} id={`invoice-${field.key}`}>
            <label className="field">
              {field.label}
              {field.key === "portCfs" || (field.requiredWhenLoose && cargoType === "LOOSE") ? " (required)" : ""}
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
            {field.key === "portCfs" && !current ? <p className="flash bad">Invoice required</p> : null}
            {field.key !== "portCfs" && required ? <p className="flash bad">Invoice required</p> : null}
            {versions.map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                {file.missingNote ? <span className="warn">{file.missingNote}</span> : <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>}
                <span>v{file.version} · {file.uploadedBy} · {formatNairobiStamp(file.uploadedAt)}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
          </section>
        );
      })}
      {shippingLocked ? (
        <section className="section">
          <h2>Shipping charges</h2>
          <p>{initial.shippingCurrency} {initial.shippingAmount.toLocaleString("en-KE")} = KSH {live.shippingKsh.toLocaleString("en-KE")}</p>
          <p className="muted">Prefilled from the approved DO payment, with its invoice.</p>
          {invoices.filter((file) => file.fieldKey === "shipping" || file.fieldKey === "doinvoice:shipping").map((file) => (
            <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
              {file.missingNote ? <span className="warn">{file.missingNote}</span> : <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>}
              <span>v{file.version} · {file.uploadedBy} · {formatNairobiStamp(file.uploadedAt)}{file.superseded ? " · replaced" : ""}</span>
            </div>
          ))}
        </section>
      ) : null}
      {billed.length ? (
        <section className="section">
          <h2>Approved extra charges</h2>
          {billed.map((line) => <p key={line.label}>{line.label} · KSH {line.ksh.toLocaleString("en-KE")}</p>)}
        </section>
      ) : null}
      <div className="form-grid">
        {ACCOUNTING_FIELDS.filter((field) => !field.requiresAttachment && field.key !== "transportation").map((field) => (
          <label className="field" key={field.key}>
            {field.label}
            <input name={field.key} inputMode="decimal" defaultValue={String(initial[field.key as "kraFacilitation"] ?? 0)} />
          </label>
        ))}
        <label className="field">Transportation per container (KSH)
          <input name="transportPerContainer" inputMode="decimal" value={perContainer} onChange={(event) => setPerContainer(event.target.value)} />
        </label>
        <label className="field">Containers on BL
          <input name="containerCount" readOnly value={String(containerCount)} />
        </label>
        <label className="field">Total Transportation (KSH)
          <input name="transportation" readOnly value={transportTotal(amountOrZero(perContainer), containerCount).toLocaleString("en-KE")} />
        </label>
        <label className="field">DESTINATION / Final Destination Town
          <DestinationCombo name="destination" towns={destinations} value={destination} previous={initial.destination} onChange={setDestination} />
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
      <p className="stamp">TOTAL AMOUNT KSH {(live.totalKsh + billed.reduce((sum, line) => sum + line.ksh, 0)).toLocaleString("en-KE", { minimumFractionDigits: 2 })}</p>
      <button className="btn" disabled={pending || locked} type="submit">{pending ? "Saving" : "Save statement"}</button>
    </form>
  );
}
