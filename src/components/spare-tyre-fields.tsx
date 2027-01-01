"use client";

import { TYRE_CONDITIONS, TYRE_POSITIONS } from "@/lib/tyres";

export function SpareTyreFields({ qty }: { qty: number }) {
  const count = Math.max(0, Math.min(12, Math.round(qty) || 0));
  if (!count) return null;
  return (
    <div className="spare-tyre-fields">
      {Array.from({ length: count }, (_, index) => (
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
        </fieldset>
      ))}
    </div>
  );
}
