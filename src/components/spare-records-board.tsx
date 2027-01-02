"use client";

import { useMemo, useState } from "react";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { spareRecordMatches } from "@/lib/spares-records";

type Row = { id: string; label: string; waiting: boolean; editable?: boolean };

const SECTIONS: { title: string; entity: string; key: string }[] = [
  { title: "Parts", entity: "PART", key: "parts" },
  { title: "Suppliers", entity: "SUPPLIER", key: "suppliers" },
  { title: "Customers", entity: "CUSTOMER", key: "customers" },
  { title: "Purchase orders", entity: "ORDER", key: "orders" },
  { title: "Receipts", entity: "RECEIPT", key: "receipts" },
  { title: "Sale and issue requests", entity: "ISSUE", key: "issues" },
  { title: "Invoices", entity: "INVOICE", key: "invoices" },
  { title: "Returns", entity: "RETURN", key: "returns" },
  { title: "Payments", entity: "PAYMENT", key: "payments" },
  { title: "Stock counts", entity: "COUNT", key: "counts" },
  { title: "Price proposals", entity: "PRICE", key: "prices" },
];

export function SpareRecordsBoard({ board, canEditOrders }: { board: Record<string, Row[]>; canEditOrders: boolean }) {
  const [query, setQuery] = useState("");
  const sections = useMemo(() => SECTIONS.map((section) => ({
    ...section,
    rows: (board[section.key] || []).filter((row) => spareRecordMatches(row.label, query)),
  })), [board, query]);
  const shown = sections.reduce((sum, section) => sum + section.rows.length, 0);

  return (
    <>
      <label className="field">Search records
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Supplier, part, plate, invoice, amount, or date" />
      </label>
      {query.trim() && shown === 0 ? <p className="muted">No records match that search.</p> : null}
      {sections.map((section) => (
        <section key={section.key} className="section">
          <h2>{section.title}</h2>
          {section.rows.length === 0 ? <p className="muted">{query.trim() ? "No matching records." : "None."}</p> : null}
          {section.rows.map((row) => (
            <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
              <p><b>{row.label}</b></p>
              {canEditOrders && section.entity === "ORDER" && row.editable ? <p><a className="btn secondary" href={`/spares/orders/${row.id}/edit?back=/spares/records`}>Edit order</a></p> : null}
              <SpareDeleteRequest entity={section.entity} entityId={row.id} back="/spares/records" waiting={row.waiting} canRequest />
            </article>
          ))}
        </section>
      ))}
    </>
  );
}
