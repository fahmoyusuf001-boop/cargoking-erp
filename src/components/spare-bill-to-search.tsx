"use client";

import { useMemo, useState } from "react";

export type SpareBillToChoice = { id: string; name: string; phone?: string | null };

export function SpareBillToSearch({
  customers,
  value,
  onChange,
}: {
  customers: SpareBillToChoice[];
  value: SpareBillToChoice | null;
  onChange: (customer: SpareBillToChoice | null) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    return customers.filter((customer) => customer.name.toLowerCase().includes(needle) || (customer.phone || "").includes(needle)).slice(0, 8);
  }, [customers, query]);

  return (
    <div className="spare-truck-search">
      <input type="hidden" name="customerId" value={value?.id || ""} />
      <label className="field">Bill to (who pays)
        <input
          className="input"
          value={value && !query ? value.name : query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (value) onChange(null);
          }}
          placeholder="Type a customer name"
          autoComplete="off"
        />
      </label>
      <p className="muted">The account this sale is charged to.</p>
      {value ? <p>{value.name}</p> : null}
      {matches.length ? (
        <div className="spare-truck-hits">
          {matches.map((customer) => (
            <button
              key={customer.id}
              className="spare-truck-hit"
              type="button"
              onClick={() => {
                onChange(customer);
                setQuery("");
              }}
            >
              <b>{customer.name}</b>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
