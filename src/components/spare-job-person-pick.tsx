"use client";

import { useState } from "react";

type PersonOption = { kind: string; name: string; phone: string };

export function SpareJobPersonPick({
  kind,
  people,
  nameField,
  phoneField,
  defaultName = "",
  defaultPhone = "",
  nameLabel,
  phoneLabel,
  phoneRequired = false,
}: {
  kind: string;
  people: PersonOption[];
  nameField: string;
  phoneField: string;
  defaultName?: string;
  defaultPhone?: string;
  nameLabel: string;
  phoneLabel: string;
  phoneRequired?: boolean;
}) {
  const saved = people.filter((row) => row.kind === kind);
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState(defaultPhone);
  return (
    <>
      {saved.length ? (
        <label className="field">Saved {kind.toLowerCase()}
          <select
            defaultValue=""
            onChange={(event) => {
              const row = saved.find((person) => `${person.name}|${person.phone}` === event.target.value);
              if (!row) return;
              setName(row.name);
              setPhone(row.phone);
            }}
          >
            <option value="">Pick a saved {kind.toLowerCase()}, or type below</option>
            {saved.map((row) => <option key={`${row.name}-${row.phone}`} value={`${row.name}|${row.phone}`}>{row.name}{row.phone ? ` · ${row.phone}` : ""}</option>)}
          </select>
        </label>
      ) : null}
      <label className="field">{nameLabel}
        <input name={nameField} required value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="field">{phoneLabel}
        <input name={phoneField} required={phoneRequired} value={phone} onChange={(event) => setPhone(event.target.value)} />
      </label>
    </>
  );
}
