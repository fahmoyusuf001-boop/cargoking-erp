"use client";

import { useEffect, useState } from "react";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";

export function FleetTruckAddForm() {
  const [ownFleet, setOwnFleet] = useState("yes");
  const [name, setName] = useState("");
  const [existingNames, setExistingNames] = useState<string[]>([]);
  const [canConfirmSimilar, setCanConfirmSimilar] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  useEffect(() => {
    fetch("/api/transport/owner-names").then((response) => response.json()).then((body: { names?: string[]; canConfirmSimilar?: boolean }) => {
      setExistingNames(body.names || []);
      setCanConfirmSimilar(Boolean(body.canConfirmSimilar));
    }).catch(() => undefined);
  }, []);
  return (
    <form
      className="form-grid"
      style={{ marginTop: 12 }}
      action="/api/forms"
      method="post"
      onSubmit={(event) => {
        if (ownFleet === "no" && similarNameBlocksSave(name, existingNames, canConfirmSimilar, confirmSimilar)) event.preventDefault();
      }}
    >
      <input type="hidden" name="_action" value="add-truck" />
      <input type="hidden" name="_back" value="/fleet" />
      <label className="field">Registration<input name="registration" required /></label>
      <label className="field">Type<input name="truckType" defaultValue="Flatbed" /></label>
      <label className="field">Own fleet
        <select name="ownFleet" value={ownFleet} onChange={(event) => setOwnFleet(event.target.value)}>
          <option value="yes">Yes</option>
          <option value="no">Hired</option>
        </select>
      </label>
      {ownFleet === "no" ? (
        <label className="field">Transporter
          <input name="transporterName" value={name} onChange={(event) => setName(event.target.value.toUpperCase())} autoCapitalize="characters" required />
        </label>
      ) : null}
      {ownFleet === "no" ? <SimilarNameNotice value={name} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setName} /> : null}
      <button className="btn" type="submit">Add truck</button>
    </form>
  );
}
