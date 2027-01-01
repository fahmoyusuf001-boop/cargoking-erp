"use client";

import { useEffect, useMemo, useState } from "react";
import { driverMatchesQuery, driverQueryReady, uniqueDriverChoices, type DriverChoice } from "@/lib/drivers";

export function SpareDriverSearch({
  drivers,
  phoneRequired = false,
  initialName = "",
  initialPhone = "",
}: {
  drivers: DriverChoice[];
  phoneRequired?: boolean;
  initialName?: string;
  initialPhone?: string;
}) {
  const choices = useMemo(() => uniqueDriverChoices(drivers), [drivers]);
  const [query, setQuery] = useState(initialName);
  const [picked, setPicked] = useState<DriverChoice | null>(initialName ? { name: initialName, phone: initialPhone } : null);
  const [phone, setPhone] = useState(initialPhone);
  const matches = useMemo(() => {
    if (!driverQueryReady(query) || picked) return [];
    return choices.filter((driver) => driverMatchesQuery(driver, query)).slice(0, 8);
  }, [choices, query, picked]);
  const showNew = driverQueryReady(query) && !picked && matches.length === 0;

  useEffect(() => {
    setQuery(initialName);
    setPicked(initialName ? { name: initialName, phone: initialPhone } : null);
    setPhone(initialPhone);
  }, [initialName, initialPhone]);

  function choose(driver: DriverChoice) {
    setPicked(driver);
    setQuery(driver.name);
    setPhone(driver.phone || "");
  }

  function chooseNew() {
    const name = query.trim();
    setPicked({ name, phone: "" });
    setQuery(name);
    setPhone("");
  }

  function clear() {
    setPicked(null);
    setQuery("");
    setPhone("");
  }

  return (
    <div className="spare-truck-search">
      <input type="hidden" name="driverName" value={picked?.name || ""} />
      <label className="field">Driver
        <input
          className="input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (picked) {
              setPicked(null);
              setPhone("");
            }
          }}
          placeholder="Type part of the name or phone"
          autoComplete="off"
          required={!picked}
        />
      </label>
      {picked ? (
        <p>
          {picked.name}{phone ? ` · ${phone}` : ""}
          {" "}
          <button className="btn secondary tiny" type="button" onClick={clear}>Change</button>
        </p>
      ) : null}
      {matches.length ? (
        <div className="spare-truck-hits">
          {matches.map((driver) => (
            <button key={`${driver.id || driver.name}-${driver.phone || ""}`} className="spare-truck-hit" type="button" onClick={() => choose(driver)}>
              <b>{driver.name}</b>
              <span>{driver.phone || "No phone saved"}</span>
            </button>
          ))}
        </div>
      ) : null}
      {showNew ? (
        <button className="spare-truck-hit" type="button" onClick={chooseNew}>
          Use '{query.trim()}' as a new driver
        </button>
      ) : null}
      {picked ? (
        <label className="field">Driver phone
          <input name="driverPhone" value={phone} onChange={(event) => setPhone(event.target.value)} required={phoneRequired} />
        </label>
      ) : (
        <input type="hidden" name="driverPhone" value="" />
      )}
    </div>
  );
}
