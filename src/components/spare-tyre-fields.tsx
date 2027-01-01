"use client";

import { useEffect, useState } from "react";
import { TYRE_CONDITIONS, TYRE_FIT_COUNT_MAX, TYRE_FIT_COUNT_MIN, TYRE_POSITIONS, clampTyreFitCount } from "@/lib/tyres";

export function SpareTyreFields({
  qty,
  syncQty = false,
}: {
  qty?: number;
  syncQty?: boolean;
}) {
  const [fitted, setFitted] = useState<"YES" | "NO" | "">("");
  const [count, setCount] = useState(clampTyreFitCount(qty || 1));

  useEffect(() => {
    if (!syncQty) return;
    setCount(clampTyreFitCount(qty || 1));
  }, [qty, syncQty]);

  const rows = fitted === "YES" ? count : 0;

  return (
    <div className="spare-tyre-fields">
      <input type="hidden" name="newTyresFitted" value={fitted} />
      <p className="spare-tyre-question">New tyres fitted?</p>
      <div className="spare-tyre-yesno">
        <button className={fitted === "YES" ? "btn spares-big" : "btn secondary spares-big"} type="button" onClick={() => setFitted("YES")}>YES</button>
        <button className={fitted === "NO" ? "btn spares-big" : "btn secondary spares-big"} type="button" onClick={() => setFitted("NO")}>NO</button>
      </div>
      {fitted === "YES" ? (
        <>
          <p className="spare-tyre-question">How many?</p>
          <div className="spare-tyre-stepper">
            <button className="btn secondary spares-big" type="button" onClick={() => setCount((current) => clampTyreFitCount(current - 1))} disabled={syncQty || count <= TYRE_FIT_COUNT_MIN}>−</button>
            <input
              name="tyreCount"
              inputMode="numeric"
              value={count}
              readOnly={syncQty}
              onChange={(event) => setCount(clampTyreFitCount(Number(event.target.value)))}
              aria-label="How many tyres"
            />
            <button className="btn secondary spares-big" type="button" onClick={() => setCount((current) => clampTyreFitCount(current + 1))} disabled={syncQty || count >= TYRE_FIT_COUNT_MAX}>+</button>
          </div>
          {Array.from({ length: rows }, (_, index) => (
            <fieldset key={index} className="inspection-item">
              <legend>Tyre {index + 1}</legend>
              <label className="field">Serial number
                <input name="tyreSerial" required autoCapitalize="characters" />
              </label>
              <label className="field">Position
                <select name="tyrePosition" required defaultValue="">
                  <option value="">Choose position</option>
                  {TYRE_POSITIONS.map((position) => <option key={position.key} value={position.key}>{position.label}</option>)}
                </select>
              </label>
              <label className="field">Condition
                <select name="tyreCondition" required defaultValue="NEW">
                  {TYRE_CONDITIONS.map((condition) => <option key={condition} value={condition}>{condition}</option>)}
                </select>
              </label>
              <label className="field">Old tyre serial removed
                <input name="tyreOldSerial" autoCapitalize="characters" />
              </label>
            </fieldset>
          ))}
        </>
      ) : null}
    </div>
  );
}
