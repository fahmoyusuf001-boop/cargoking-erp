"use client";

import { useMemo, useState } from "react";
import { fleetOwnerFromCompany } from "@/lib/transport";
import { TWO_NAMES_MESSAGE, truckOwnerFieldsIssue } from "@/lib/truck-registry";
import { SimilarNameNotice, similarNameBlocksSave } from "@/components/similar-name-notice";

export function TruckOwnerFields({
  companies,
  ownerDefault = "",
  companyDefault = "",
  ownerName = "ownerName",
  companyName = "truckCompany",
  ownerLabel = "Truck Owner",
  companyLabel = "Truck Company",
}: {
  companies: { id: string; name: string }[];
  ownerDefault?: string;
  companyDefault?: string;
  ownerName?: string;
  companyName?: string;
  ownerLabel?: string;
  companyLabel?: string;
}) {
  const [owner, setOwner] = useState(ownerDefault.toUpperCase());
  const [company, setCompany] = useState(companyDefault.toUpperCase());
  const issue = useMemo(() => {
    if (!owner.trim() && !company.trim()) return "";
    const mapped = fleetOwnerFromCompany(company || owner);
    return truckOwnerFieldsIssue({
      ownerName: owner,
      ownerCompany: mapped.ownerCompany,
      ownerOther: mapped.ownerOther,
      truckCompany: company,
      transporterName: owner,
    }) || "";
  }, [owner, company]);

  return (
    <>
      <label className="field">{ownerLabel}
        <input
          name={ownerName}
          required
          value={owner}
          onChange={(event) => setOwner(event.target.value.toUpperCase())}
          autoCapitalize="characters"
          aria-invalid={issue ? true : undefined}
        />
      </label>
      <label className="field">{companyLabel}
        <select name={companyName} required value={company} onChange={(event) => setCompany(event.target.value)} aria-invalid={issue ? true : undefined}>
          <option value="">Choose company</option>
          {company && !companies.some((row) => row.name === company) ? <option value={company}>{company.toUpperCase()}</option> : null}
          {companies.map((row) => <option key={row.id} value={row.name}>{row.name.toUpperCase()}</option>)}
        </select>
      </label>
      {issue ? <p className="flash bad" role="alert">{issue || TWO_NAMES_MESSAGE}</p> : null}
    </>
  );
}

export function TruckRegisterForm({
  companies,
  existingNames = [],
  canConfirmSimilar = false,
  plateDefault = "",
  ownerDefault = "",
  phoneDefault = "",
  companyDefault = "",
}: {
  companies: { id: string; name: string }[];
  existingNames?: string[];
  canConfirmSimilar?: boolean;
  plateDefault?: string;
  ownerDefault?: string;
  phoneDefault?: string;
  companyDefault?: string;
}) {
  const [plate, setPlate] = useState(plateDefault);
  const [owner, setOwner] = useState(ownerDefault.toUpperCase());
  const [company, setCompany] = useState(companyDefault.toUpperCase());
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const issue = (() => {
    if (!owner.trim() && !company.trim()) return "";
    const mapped = fleetOwnerFromCompany(company || owner);
    return truckOwnerFieldsIssue({
      ownerName: owner,
      ownerCompany: mapped.ownerCompany,
      ownerOther: mapped.ownerOther,
      truckCompany: company,
      transporterName: owner,
    }) || "";
  })();

  return (
    <form
      className="form-grid"
      action="/api/transport/truck"
      method="post"
      onSubmit={(event) => {
        if (!issue && !similarNameBlocksSave(owner, existingNames, canConfirmSimilar, confirmSimilar)) return;
        event.preventDefault();
      }}
    >
      <label className="field">Truck Number
        <input name="truckNumber" required value={plate} onChange={(event) => setPlate(event.target.value)} autoCapitalize="characters" />
      </label>
      <label className="field">Truck Owner
        <input name="ownerName" required value={owner} onChange={(event) => setOwner(event.target.value.toUpperCase())} autoCapitalize="characters" aria-invalid={issue ? true : undefined} />
      </label>
      <label className="field">Truck Company
        <select name="truckCompany" required value={company} onChange={(event) => setCompany(event.target.value)} aria-invalid={issue ? true : undefined}>
          <option value="">Choose company</option>
          {companies.map((row) => <option key={row.id} value={row.name}>{row.name.toUpperCase()}</option>)}
        </select>
      </label>
      {issue ? <p className="flash bad" role="alert" style={{ gridColumn: "1 / -1" }}>{issue}</p> : null}
      <div style={{ gridColumn: "1 / -1" }}>
        <SimilarNameNotice value={owner} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwner} />
      </div>
      <label className="field">Trailer plate<input name="trailerPlate" /></label>
      <label className="field">Make / model<input name="makeModel" /></label>
      <label className="field">Year<input name="year" inputMode="numeric" /></label>
      <label className="field">Chassis number<input name="chassisNumber" /></label>
      <label className="field">Type
        <select name="truckType"><option>Flatbed</option><option>Skeleton</option></select>
      </label>
      <label className="field">ID or company reg no.<input name="ownerIdNo" /></label>
      <label className="field">KRA PIN<input name="kraPin" /></label>
      <label className="field">Owner phone<input name="ownerPhone" required defaultValue={phoneDefault} /></label>
      <label className="field">Driver name<input name="driverName" /></label>
      <label className="field">Driver ID<input name="driverIdNo" /></label>
      <label className="field">Licence no.<input name="driverLicence" /></label>
      <label className="field">Driver phone<input name="driverPhone" /></label>
      <button className="btn" type="submit">Register truck</button>
    </form>
  );
}

export function TruckRegistryEdit({
  truckId,
  registration,
  ownerDefault,
  companyDefault,
  companies,
  existingNames = [],
  canConfirmSimilar = false,
}: {
  truckId: string;
  registration: string;
  ownerDefault: string;
  companyDefault: string;
  companies: { id: string; name: string }[];
  existingNames?: string[];
  canConfirmSimilar?: boolean;
}) {
  const [owner, setOwner] = useState(ownerDefault.toUpperCase());
  const [company, setCompany] = useState(companyDefault.toUpperCase());
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const issue = (() => {
    if (!owner.trim() && !company.trim()) return "";
    const mapped = fleetOwnerFromCompany(company || owner);
    return truckOwnerFieldsIssue({
      ownerName: owner,
      ownerCompany: mapped.ownerCompany,
      ownerOther: mapped.ownerOther,
      truckCompany: company,
      transporterName: owner,
    }) || "";
  })();
  return (
    <form
      className="row"
      action="/api/transport/truck"
      method="post"
      onSubmit={(event) => {
        const unchanged = owner.trim().toUpperCase() === ownerDefault.trim().toUpperCase();
        if (!issue && (unchanged || !similarNameBlocksSave(owner, existingNames, canConfirmSimilar, confirmSimilar))) return;
        event.preventDefault();
      }}
    >
      <input type="hidden" name="action" value="edit" />
      <input type="hidden" name="id" value={truckId} />
      <input
        name="ownerName"
        required
        value={owner}
        onChange={(event) => setOwner(event.target.value.toUpperCase())}
        autoCapitalize="characters"
        aria-label={`Truck Owner for ${registration}`}
        aria-invalid={issue ? true : undefined}
      />
      <select
        name="truckCompany"
        required
        value={company}
        onChange={(event) => setCompany(event.target.value)}
        aria-label={`Truck Company for ${registration}`}
        aria-invalid={issue ? true : undefined}
      >
        <option value="">Choose company</option>
        {company && !companies.some((row) => row.name === company) ? <option value={company}>{company.toUpperCase()}</option> : null}
        {companies.map((row) => <option key={row.id} value={row.name}>{row.name.toUpperCase()}</option>)}
      </select>
      <button className="btn secondary tiny" type="submit">Save</button>
      <label className="tick">
        <input type="checkbox" name="syncHistory" value="yes" defaultChecked />
        <span>Also update past fuel and Field Loading records that still show this truck&apos;s previous owner or company</span>
      </label>
      {owner.trim().toUpperCase() === ownerDefault.trim().toUpperCase() ? null : <SimilarNameNotice value={owner} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setOwner} />}
      {issue ? <p className="flash bad" role="alert">{issue}</p> : null}
    </form>
  );
}

export function TruckCompanyAddForm({ existingNames = [], canConfirmSimilar = false }: { existingNames?: string[]; canConfirmSimilar?: boolean }) {
  const [name, setName] = useState("");
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const issue = name.trim() ? truckOwnerFieldsIssue({ ownerName: name, ownerCompany: "OTHER", truckCompany: name, transporterName: name }) || "" : "";
  return (
    <form
      className="row"
      action="/api/fuel/company"
      method="post"
      onSubmit={(event) => {
        if (!issue && !similarNameBlocksSave(name, existingNames, canConfirmSimilar, confirmSimilar)) return;
        event.preventDefault();
      }}
    >
      <label className="field">Add truck company
        <input name="name" required value={name} onChange={(event) => setName(event.target.value.toUpperCase())} autoCapitalize="characters" aria-invalid={issue ? true : undefined} />
      </label>
      <button className="btn secondary" type="submit">Add company</button>
      <SimilarNameNotice value={name} existingNames={existingNames} canConfirm={canConfirmSimilar} confirmed={confirmSimilar} onConfirm={setConfirmSimilar} onUseExisting={setName} />
      {issue ? <p className="flash bad" role="alert">{issue}</p> : null}
    </form>
  );
}
