import Link from "next/link";
import { notFound } from "next/navigation";
import { ContainerSwitch } from "@/components/container-switch";
import { DocLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { EntryNumberField } from "@/components/entry-number-field";
import { formatDisplayDate, formatMonthLabel, formatNairobiStamp } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { arrivalLabel } from "@/lib/vessel-arrival";
import { containerSummary } from "@/lib/office";
import { equipmentHint, specialCargoLabel, TRANSPORT_TYPES, TRANSPORT_TYPE_LABEL } from "@/lib/transport-rates";
import { SpecialCargoTag } from "@/components/special-cargo-tag";
import { can, canConfirmVesselArrival, canOverrideReady } from "@/lib/permissions";
import { slotMeta } from "@/lib/slots";
import { STAGES } from "@/lib/stages";
import { getCurrentUser } from "@/lib/session";
import { projectBl } from "@/lib/bl-view";
import { fieldRestricted } from "@/lib/permissions";
import { loadRecord, referenceData } from "@/server/queries";

export default async function BlPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = (await getCurrentUser())!;
  const { id } = await params;
  const query = await searchParams;
  const loaded = await loadRecord(user, id);
  if (!loaded) notFound();
  if (fieldRestricted(user) && loaded.full.allocatedToId !== user.id) {
    return <section className="section"><h1>This file is not allocated to you.</h1></section>;
  }
  const view = projectBl(loaded.full, user);
  const refs = await referenceData();
  const accounts = can(user, "ACCOUNTS", "edit");
  const clearing = can(user, "CLEARING", "edit");
  const port = can(user, "PORT", "edit") || clearing;
  const transport = can(user, "TRANSPORT", "edit");
  const guarantees = can(user, "GUARANTEES", "edit");
  const owner = canOverrideReady(user);
  const showMoney = "charges" in view && view.charges;
  const globalMissing = owner || can(user, "ACCOUNTS", "view") ? loaded.full.missing.length : view.missingCount;
  const canReady = loaded.full.missing.length === 0 && (owner || accounts);
  const upload = (slot: string) => {
    const meta = slotMeta(slot);
    if (meta.financial) return accounts;
    return can(user, meta.module, "edit");
  };
  const docs = (slot: string) => view.documents.filter((file) => file.slotKey === slot || file.slotKey.startsWith(`${slot}:`));

  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      <p><Link className="btn secondary" href="/updates">Back</Link></p>
      <section className="section">
        <div className="cover">
          <div>
            <p className="label">{view.etaMonth ? formatMonthLabel(view.etaMonth) : "No ETA"} · {view.fileType}</p>
            <h1>{view.blNumber}{view.containers?.length ? ` ${containerSummary(view.containers.map((container) => ({ size: container.size, kind: container.type })))}` : ""}</h1>
            <p>{view.clientName} pays · {view.consigneeName} is the consignee</p>
            <p className="muted" style={{ marginTop: 6 }}>{view.stageLabel} · {view.cargoType} · {view.shippingLine || "Shipping line not set"} · {view.vessel || "Vessel not set"}</p>
            <div className="steps" style={{ marginTop: 10 }}>
              {STAGES.filter((stage) => !(view.cargoType === "LOOSE" && stage.key === "EMPTY_RETURN")).map((stage) => (
                <span key={stage.key} className={stage.key === view.stage ? "on" : undefined}>{stage.label.replace(/^\d+\.\s/, "")}</span>
              ))}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className={`stamp ${view.missingCount === 0 ? "green" : "red"}`}>
              {owner || can(user, "ACCOUNTS", "view") ? `Missing items (${globalMissing})` : `Your missing items (${view.missingCount})`}
            </div>
            <div style={{ marginTop: 8 }}><span className={`pill ${view.urgency.colour}`}>{view.urgency.colour}</span></div>
            <p className="muted" style={{ marginTop: 8 }}>
              Duty {view.payment.duty} · Shipping {view.payment.shipping} · Port {view.payment.port}
            </p>
            <p>{arrivalLabel({ arrivedAt: view.vesselArrivedAt, source: view.vesselArrivalSource, hold: Boolean(view.vesselArrivalHold), by: view.vesselArrivedByName }) || "Vessel not confirmed arrived at Mombasa."}</p>
            {canConfirmVesselArrival(user) ? (
              <form action="/api/updates/vessel-arrival" method="post">
                <input type="hidden" name="blId" value={loaded.full.id} />
                <input type="hidden" name="back" value={`/bls/${loaded.full.id}`} />
                <input type="hidden" name="arrived" value={view.vesselArrivedAt && !view.vesselArrivalHold ? "no" : "yes"} />
                <button className="btn secondary" type="submit">{view.vesselArrivedAt && !view.vesselArrivalHold ? "Clear Mombasa arrival" : "Vessel arrived (Mombasa)"}</button>
              </form>
            ) : null}
          </div>
        </div>
      </section>

      <section className="section" id="missing">
        <h2>Missing items ({view.missingCount})</h2>
        {view.missingItems.length === 0 ? <p>Nothing open in the modules you can see.</p> : (
          <div className="missing">
            {view.missingItems.map((item) => (
              <a key={item.key} href={`#${item.anchor}`}>Stage {item.stage} — {item.label}</a>
            ))}
          </div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <form action={`/api/bls/${loaded.full.id}/ready`} method="post">
            <input type="hidden" name="action" value="ready" />
            <button className="btn" disabled={!canReady} type="submit">Mark ready</button>
          </form>
          <form action={`/api/bls/${loaded.full.id}/ready`} method="post">
            <input type="hidden" name="action" value="close" />
            <button className="btn secondary" disabled={!(owner && loaded.full.missing.length === 0) || loaded.full.closed} type="submit">Close BL</button>
          </form>
        </div>
        {owner && loaded.full.missing.length > 0 ? (
          <form className="form-grid" style={{ marginTop: 12 }} action={`/api/bls/${loaded.full.id}/ready`} method="post">
            <input type="hidden" name="action" value="override-ready" />
            <label className="field">Owner override reason
              <input name="reason" required minLength={8} placeholder="Why this file can move with gaps" />
            </label>
            <button className="btn secondary" type="submit">Override and mark ready</button>
          </form>
        ) : null}
        {view.ready ? <p className="muted">Ready{view.readyViaOverride ? ` by owner override: ${view.overrideReason}` : ""}.</p> : null}
      </section>

      <section className="section" id="eta">
        <h2>File</h2>
        <div className="kvs">
          <span>Goods</span><b>{view.goodsDescription || "—"}</b>
          <span>CFS / port</span><b>{view.cfsOrPort || "—"}</b>
          <span>ETA</span><b>{formatDisplayDate(view.eta)}</b>
          <span>Allocated</span><b>{view.allocatedTo || "—"}</b>
          <span>HS code</span><b>{view.hsCode || "—"}</b>
        </div>
        {clearing ? (
          <form className="form-grid" style={{ marginTop: 12 }} action={`/api/bls/${loaded.full.id}/update`} method="post">
            <label className="field">ETA<input type="date" name="eta" defaultValue={view.eta || ""} /></label>
            <label className="field">Stage
              <select name="stage" defaultValue={view.stage}>{STAGES.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select>
            </label>
            <label className="field">Goods<input name="goodsDescription" defaultValue={view.goodsDescription || ""} /></label>
            <label className="field">HS code<input name="hsCode" defaultValue={view.hsCode || ""} /></label>
            <label className="field">Vessel<input name="vessel" defaultValue={view.vessel || ""} /></label>
            <label className="field">Voyage<input name="voyage" defaultValue={view.voyage || ""} /></label>
            <label className="field">Allocated
              <select name="allocatedToId" defaultValue={loaded.full.allocatedToId || ""}>
                <option value="">—</option>
                {refs.users.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </label>
            <label className="field">Shipping line
              <select name="shippingLineId" defaultValue={loaded.record.shippingLineId || ""}>
                <option value="">—</option>
                {refs.lines.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}
              </select>
            </label>
            <button className="btn" type="submit">Save file</button>
          </form>
        ) : null}
        <SlotList files={docs("bl_copy")} />
        {upload("bl_copy") ? <UploadSlot blId={loaded.full.id} slot="bl_copy" label="BL copy / telex release" /> : null}
        <SlotList files={docs("commercial_invoice")} />
        {upload("commercial_invoice") ? <UploadSlot blId={loaded.full.id} slot="commercial_invoice" label="Commercial invoice" /> : null}
        <SlotList files={docs("packing_list")} />
        {upload("packing_list") ? <UploadSlot blId={loaded.full.id} slot="packing_list" label="Packing list" /> : null}
        {view.etaChanges.length ? (
          <div style={{ marginTop: 10 }}>
            {view.etaChanges.map((change, index) => (
              <p key={index} className="muted">ETA {formatDisplayDate(change.oldEta)} → {formatDisplayDate(change.newEta)} · {change.by}</p>
            ))}
          </div>
        ) : null}
      </section>

      {view.containers.length ? (
        <section className="section" id="containers">
          <h2>Containers</h2>
          {equipmentHint({ description: view.goodsDescription, sizes: view.containers.map((container) => container.size), types: view.containers.map((container) => container.type) }) && view.containers.some((container) => (container.transportType || "NORMAL") === "NORMAL") ? (
            <p className="flash bad">This BL description or size hints at {equipmentHint({ description: view.goodsDescription, sizes: view.containers.map((container) => container.size), types: view.containers.map((container) => container.type) })}. Confirm the transport type on each container.</p>
          ) : null}
          <table>
            <thead><tr><th>Number</th><th>Size</th><th>Status</th><th>Discharge</th><th>Free days end</th></tr></thead>
            <tbody>
              {view.containers.map((container) => (
                <tr key={container.id}>
                  <td>{container.number} <SpecialCargoTag label={specialCargoLabel({ transportType: container.transportType, containerType: container.type, dg: container.dg })} /></td>
                  <td>{container.size}{container.type}</td>
                  <td>{container.status}</td>
                  <td>{formatDisplayDate(container.dischargeDate)}{container.dischargeEstimated ? <> <span className="pill amber">Est.</span></> : null}</td>
                  <td>{formatDisplayDate(container.freeDaysEnd)}{container.daysLeft != null ? ` (${container.daysLeft}d)` : ""}{container.dischargeEstimated ? <> <span className="pill amber">Est.</span></> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ContainerSwitch items={view.containers.map((container) => ({ id: container.id, label: `${container.number} · ${container.size}${container.type}` }))}>
            {view.containers.map((container) => (
              <div key={container.id} className="kvs" style={{ marginTop: 12 }}>
                <span>Seal</span><b>{container.seal || "—"}</b>
                <span>Weight kg</span><b>{container.weightKg ?? "—"}</b>
                <span>Station</span><b>{container.station || "—"}</b>
                <span>DG / short-landed</span><b>{container.dg ? "DG " : ""}{container.shortLanding ? "Short-landed" : "—"}</b>
                <span>Transport type</span><b>{TRANSPORT_TYPE_LABEL[(container.transportType || "NORMAL") as keyof typeof TRANSPORT_TYPE_LABEL] || container.transportType || "NORMAL"}</b>
                {container.guarantee ? (
                  <>
                    <span>Empty</span><b>{container.guarantee.dropStatus} · depot {container.guarantee.depot || "—"}</b>
                    <span>Expiry</span><b>{formatDisplayDate(container.guarantee.expiryDate)}{container.guarantee.expiryVerified ? "" : " · unverified"}</b>
                    <span>Refund</span><b>{container.guarantee.refund}</b>
                    {"amount" in container.guarantee ? <><span>Guarantee</span><b>{formatMoney(Number(container.guarantee.amount || 0), (container.guarantee.currency as "KES" | "USD") || "KES")}</b></> : null}
                  </>
                ) : null}
              </div>
            ))}
          </ContainerSwitch>
          {clearing || accounts ? view.containers.map((container) => (
            <form key={`type-${container.id}`} className="form-grid" style={{ marginTop: 12 }} action="/api/admin/transport-rates" method="post">
              <input type="hidden" name="action" value="container-type" />
              <input type="hidden" name="containerId" value={container.id} />
              <input type="hidden" name="back" value={`/bls/${loaded.full.id}`} />
              <label className="field">{container.number} transport type
                <select name="transportType" defaultValue={container.transportType || "NORMAL"}>
                  {TRANSPORT_TYPES.map((type) => <option key={type} value={type}>{TRANSPORT_TYPE_LABEL[type]}</option>)}
                </select>
              </label>
              <button className="btn secondary" type="submit">Save transport type</button>
            </form>
          )) : null}
          {clearing ? (
            <form className="form-grid" style={{ marginTop: 12 }} action="/api/forms" method="post">
              <input type="hidden" name="_action" value="add-container" />
              <input type="hidden" name="blId" value={loaded.full.id} />
              <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
              <label className="field">Number<input name="number" required /></label>
              <label className="field">Size<select name="size"><option>20</option><option>40</option></select></label>
              <label className="field">Type<select name="containerType" required defaultValue=""><option value="">Select container type</option><option value="GENERAL">General</option><option value="HIGH_CUBE">High Cube</option><option value="REEFER">Reefer</option><option value="OPEN_TOP">Open Top</option><option value="FLAT_RACK">Flat Rack</option><option value="TANK">Tank</option></select></label>
              <label className="field">Seal<input name="seal" /></label>
              <label className="field">Discharge<input type="date" name="dischargeDate" /></label>
              <button className="btn" type="submit">Add container</button>
            </form>
          ) : null}
        </section>
      ) : null}

      {view.looseLines.length ? (
        <section className="section" id="loose">
          <h2>Loose cargo</h2>
          <table>
            <thead><tr><th>Package</th><th>Pieces</th><th>Delivered</th><th>Remaining</th><th>Weight kg</th><th>CBM</th></tr></thead>
            <tbody>
              {view.looseLines.map((line) => (
                <tr key={line.id}>
                  <td>{line.packageType}</td><td>{line.pieces}</td><td>{line.deliveredPieces}</td><td>{line.remainingPieces}</td><td>{line.weightKg}</td><td>{line.cbm ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {(clearing || transport) && view.cargoType !== "CONTAINERISED" ? (
        <form className="form-grid" action="/api/forms" method="post">
          <input type="hidden" name="_action" value="add-loose" />
          <input type="hidden" name="blId" value={loaded.full.id} />
          <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
          <label className="field">Package<input name="packageType" defaultValue="Coils" /></label>
          <label className="field">Pieces<input name="pieces" type="number" /></label>
          <label className="field">Weight kg<input name="weightKg" type="number" step="0.01" /></label>
          <label className="field">CBM<input name="cbm" type="number" step="0.001" /></label>
          <button className="btn" type="submit">Add loose line</button>
        </form>
      ) : null}

      {view.customs ? (
        <section className="section" id="idf">
          <h2>Clearing and release</h2>
          <div className="kvs">
            <span>IDF</span><b>{view.customs.idfNumber || "—"} {view.customs.icmsRef ? `· iCMS ${view.customs.icmsRef}` : ""}</b>
            <span>Entry</span><b id="entry">{view.customs.entryNumber || "—"} · {formatDisplayDate(view.customs.entryDate)}</b>
            <span>Release</span><b id="release">{formatDisplayDate(view.customs.releaseDate)}</b>
            <span>KEBS</span><b id="coc">{view.customs.kebsStatus || "—"}</b>
            <span>Duty payment</span><b>{view.payment.duty}</b>
          </div>
          {clearing ? (
            <form className="form-grid" style={{ marginTop: 12 }} action="/api/forms" method="post">
              <input type="hidden" name="_action" value="save-customs" />
              <input type="hidden" name="blId" value={loaded.full.id} />
              <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
              <label className="field">IDF number<input name="idfNumber" defaultValue={view.customs.idfNumber || ""} /></label>
              <label className="field">IDF date<input type="date" name="idfDate" defaultValue={view.customs.idfDate || ""} /></label>
              <label className="field">iCMS ref<input name="icmsRef" defaultValue={view.customs.icmsRef || ""} /></label>
              <EntryNumberField defaultValue={view.customs.entryNumber || ""} previous={view.customs.entryNumber || ""} />
              <label className="field">Entry date<input type="date" name="entryDate" defaultValue={view.customs.entryDate || ""} /></label>
              <label className="field">Release date<input type="date" name="releaseDate" defaultValue={view.customs.releaseDate || ""} /></label>
              <label className="field">KEBS status<input name="kebsStatus" defaultValue={view.customs.kebsStatus || ""} /></label>
              <button className="btn" type="submit">Save clearing</button>
            </form>
          ) : null}
          <SlotList files={docs("idf")} />
          {upload("idf") ? <UploadSlot blId={loaded.full.id} slot="idf" label="IDF document" /> : null}
          <SlotList files={docs("coc")} />
          {upload("coc") ? <UploadSlot blId={loaded.full.id} slot="coc" label="KEBS / PVoC certificate" /> : null}
          <SlotList files={docs("entry")} />
          {upload("entry") ? <UploadSlot blId={loaded.full.id} slot="entry" label="Entry assessment" /> : null}
          <SlotList files={docs("release_order")} />
          {upload("release_order") ? <UploadSlot blId={loaded.full.id} slot="release_order" label="Release order" /> : null}
          <div id="holds" style={{ marginTop: 10 }}>
            {view.holds.map((hold) => (
              <p key={hold.id}>{hold.authority}: {hold.reason} {hold.clearedAt ? `cleared ${formatDisplayDate(hold.clearedAt)}` : "open"}
                {!hold.clearedAt && clearing ? (
                  <form action="/api/forms" method="post" style={{ display: "inline" }}>
                    <input type="hidden" name="_action" value="clear-hold" />
                    <input type="hidden" name="holdId" value={hold.id} />
                    <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
                    <button className="btn tiny secondary" type="submit">Clear</button>
                  </form>
                ) : null}
              </p>
            ))}
            {clearing ? (
              <form className="row" action="/api/forms" method="post">
                <input type="hidden" name="_action" value="add-hold" />
                <input type="hidden" name="blId" value={loaded.full.id} />
                <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
                <input name="authority" placeholder="KRA / KEBS / Port Health" />
                <input name="reason" placeholder="Reason" />
                <button className="btn tiny" type="submit">Add hold</button>
              </form>
            ) : null}
          </div>
        </section>
      ) : null}

      {(can(user, "PORT", "view") || clearing) ? (
        <section className="section" id="pickup">
          <h2>Port and storage</h2>
          <div className="kvs">
            <span>Arrival</span><b id="arrival">{formatDisplayDate(view.arrivalDate)}</b>
            <span>Free days</span><b>{view.freeDays ?? "—"} ending {formatDisplayDate(view.freeDaysEnd)} {view.freeDaysLeft != null ? `(${view.freeDaysLeft}d)` : ""}</b>
            <span>Pickup order</span><b>{formatDisplayDate(view.pickupOrderDate)}</b>
            <span>DO date</span><b id="do">{formatDisplayDate(view.doDate)}</b>
            <span>Port payment</span><b>{view.payment.port}</b>
            <span>Remarshalling</span><b>{view.remarshallingRisk ? "At risk" : "No flag"}</b>
          </div>
          {port ? (
            <form className="form-grid" style={{ marginTop: 12 }} action={`/api/bls/${loaded.full.id}/update`} method="post">
              <label className="field">Free days<input name="freeDays" type="number" defaultValue={view.freeDays ?? 4} /></label>
              <label className="field">Arrival<input type="date" name="arrivalDate" defaultValue={view.arrivalDate || ""} /></label>
              <label className="field">Pickup order date<input type="date" name="pickupOrderDate" defaultValue={view.pickupOrderDate || ""} /></label>
              <label className="field">DO date<input type="date" name="doDate" defaultValue={view.doDate || ""} /></label>
              <label className="field">CFS / port<input name="cfsOrPort" defaultValue={view.cfsOrPort || ""} /></label>
              <button className="btn" type="submit">Save port dates</button>
            </form>
          ) : null}
          <SlotList files={docs("pickup_order")} />
          {upload("pickup_order") ? <UploadSlot blId={loaded.full.id} slot="pickup_order" label="Pickup order" /> : null}
          <SlotList files={docs("gate_pass")} />
          {upload("gate_pass") ? <UploadSlot blId={loaded.full.id} slot="gate_pass" label="Gate pass" /> : null}
          <SlotList files={docs("delivery_order")} />
          {upload("delivery_order") ? <UploadSlot blId={loaded.full.id} slot="delivery_order" label="Delivery order" /> : null}
        </section>
      ) : null}

      {view.sections.includes("transport") ? (
        <section className="section" id="transport">
          <h2>Transport</h2>
          {view.trips.map((trip) => (
            <article key={trip.id} style={{ marginBottom: 12 }}>
              <strong>{trip.destination}</strong> {trip.outsideNairobi ? "· Outside Nairobi" : "· Nairobi"} · {trip.status}
              <p className="muted">{trip.truck || trip.outsideTransporter || "No truck"} · {trip.driver || "No driver"} · load {formatDisplayDate(trip.loadingDate)} · deliver {formatDisplayDate(trip.deliveryDate)} · POD {trip.pod ? "on file" : "missing"}</p>
              <p>Surcharge: {trip.extraStatus === "missing" ? "not on file" : trip.extraStatus === "recorded" ? "on file" : trip.extraStatus === "waived" ? "waived" : trip.extraStatus === "rate_needed" ? "rate needed" : "not required"}</p>
              {"extraAmount" in trip && trip.extraAmount != null ? <p>{formatMoney(trip.extraAmount)}</p> : null}
              {"costs" in trip && trip.costs?.length ? (
                <ul>{trip.costs.map((cost, index) => <li key={index}>{cost.kind} {formatMoney(cost.amount, cost.currency as "KES" | "USD")}</li>)}</ul>
              ) : null}
              <SlotList files={view.documents.filter((file) => file.slotKey === `pod:${trip.id}`)} />
              {upload("pod") ? <UploadSlot blId={loaded.full.id} slot={`pod:${trip.id}`} label="Proof of delivery photo" /> : null}
            </article>
          ))}
          {transport ? (
            <form className="form-grid" action="/api/forms" method="post">
              <input type="hidden" name="_action" value="add-trip" />
              <input type="hidden" name="blId" value={loaded.full.id} />
              <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
              <label className="field">Destination
                <select name="destinationName">{refs.destinations.map((destination) => <option key={destination.id}>{destination.name}</option>)}</select>
              </label>
              <label className="field">Truck
                <select name="truckId"><option value="">Outside transporter</option>{refs.trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}</select>
              </label>
              <label className="field">Driver
                <select name="driverId"><option value="">—</option>{refs.drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}</select>
              </label>
              <label className="field">Outside transporter<input name="outsideTransporter" /></label>
              <label className="field">Container
                <select name="containerId"><option value="">—</option>{view.containers.map((container) => <option key={container.id} value={container.id}>{container.number}</option>)}</select>
              </label>
              <label className="field">Loose line
                <select name="looseLineId"><option value="">—</option>{view.looseLines.map((line) => <option key={line.id} value={line.id}>{line.packageType}</option>)}</select>
              </label>
              <label className="field">Pieces<input name="piecesLoaded" type="number" /></label>
              <label className="field">Tonnes<input name="tonnesLoaded" type="number" step="0.001" /></label>
              <label className="field">Status
                <select name="status"><option>PLANNED</option><option>LOADING</option><option>IN_TRANSIT</option><option>ARRIVED</option><option>DELIVERED</option></select>
              </label>
              <button className="btn" type="submit">Add delivery leg</button>
            </form>
          ) : null}
          <SlotList files={docs("eir_full")} />
          {upload("eir_full") ? <UploadSlot blId={loaded.full.id} slot="eir_full" label="Gate-out EIR" /> : null}
        </section>
      ) : null}

      {view.sections.includes("guarantees") && view.cargoType !== "LOOSE" ? (
        <section className="section" id="guarantees">
          <h2>Empty return and guarantees</h2>
          {guarantees || accounts ? view.containers.map((container) => (
            <form key={container.id} className="form-grid" action="/api/forms" method="post" style={{ marginBottom: 10 }}>
              <input type="hidden" name="_action" value="save-guarantee" />
              <input type="hidden" name="blId" value={loaded.full.id} />
              <input type="hidden" name="containerId" value={container.id} />
              <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
              <strong style={{ gridColumn: "1 / -1" }}>{container.number} <SpecialCargoTag label={specialCargoLabel({ transportType: container.transportType, containerType: container.type, dg: container.dg })} /></strong>
              <label className="field">Depot<input name="depot" defaultValue={container.guarantee?.depot || ""} /></label>
              <label className="field">Type
                <select name="guaranteeType" defaultValue={container.guarantee?.type || "BANK_GUARANTEE"}>
                  <option value="CASH">Cash deposit</option>
                  <option value="BANK_GUARANTEE">Bank guarantee</option>
                  <option value="LOU">Letter of undertaking</option>
                </select>
              </label>
              <label className="field">Expiry<input type="date" name="expiryDate" defaultValue={container.guarantee?.expiryDate || ""} /></label>
              <label className="field">Drop status
                <select name="dropStatus" defaultValue={container.guarantee?.dropStatus || "PENDING"}>
                  <option>PENDING</option><option>DROPPED</option><option>CONFIRMED</option>
                </select>
              </label>
              <label className="field">Drop date<input type="date" name="dropDate" defaultValue={container.guarantee?.dropDate || ""} /></label>
              {accounts ? <label className="field">Amount<input name="amount" defaultValue={container.guarantee && "amount" in container.guarantee ? String(container.guarantee.amount ?? "") : ""} /></label> : null}
              {accounts ? (
                <label className="field">Refund
                  <select name="refundStatus" defaultValue="NOT_REQUESTED">
                    <option>NOT_REQUESTED</option><option>REQUESTED</option><option>RECEIVED</option>
                  </select>
                </label>
              ) : <p className="muted">Refund: {container.guarantee?.refund || "pending"}</p>}
              <button className="btn" type="submit">Save empty</button>
              <div style={{ gridColumn: "1 / -1" }}>
                <SlotList files={view.documents.filter((file) => file.slotKey === `guarantee_letter:${container.id}` || file.slotKey === `eir_empty:${container.id}`)} />
                {upload("guarantee_letter") ? <UploadSlot blId={loaded.full.id} slot={`guarantee_letter:${container.id}`} label="Guarantee letter" /> : null}
                {upload("eir_empty") ? <UploadSlot blId={loaded.full.id} slot={`eir_empty:${container.id}`} label="Empty EIR" /> : null}
              </div>
            </form>
          )) : <p className="muted">Guarantee amounts are held in Accounts. Status is visible to the guarantees desk.</p>}
        </section>
      ) : null}

      {showMoney && view.charges ? (
        <section className="section" id="charges">
          <h2>Money on this BL</h2>
          {view.duty ? (
            <div className="kvs" id="duty">
              <span>Customs value</span><b>{formatMoney(view.duty.customsValue)}</b>
              <span>Import duty</span><b>{formatMoney(view.duty.importDuty)}</b>
              <span>Excise</span><b>{formatMoney(view.duty.excise)}</b>
              <span>IDF 3.5%</span><b>{formatMoney(view.duty.idf)}</b>
              <span>RDL 2%</span><b>{formatMoney(view.duty.rdl)}</b>
              <span>VAT base</span><b>{formatMoney(view.duty.vatBaseAmount)}</b>
              <span>VAT</span><b>{formatMoney(view.duty.vat)}</b>
              <span>Estimated taxes</span><b>{formatMoney(view.duty.total)}</b>
            </div>
          ) : <p id="duty">Duty estimate is not complete.</p>}
          {accounts ? (
            <form className="form-grid" action={`/api/bls/${loaded.full.id}/update`} method="post">
              <label className="field">Customs value KES<input name="customsValue" defaultValue={loaded.record.customsValue?.toString() || ""} /></label>
              <label className="field">Duty rate<input name="dutyRate" defaultValue={loaded.record.dutyRate?.toString() || "0.25"} /></label>
              <label className="field">Excise rate<input name="exciseRate" defaultValue={loaded.record.exciseRate?.toString() || "0"} /></label>
              <button className="btn" type="submit">Recalculate duty inputs</button>
            </form>
          ) : null}
          <table>
            <thead><tr><th>Charge</th><th>Class</th><th className="num">Amount</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {view.charges.map((charge) => (
                <tr key={charge.id}>
                  <td>{charge.label}<SlotList files={view.documents.filter((file) => file.slotKey === `charge:${charge.id}` || file.slotKey === `payment:${charge.id}`)} />
                    {accounts ? <UploadSlot blId={loaded.full.id} slot={`charge:${charge.id}`} label="Invoice under this amount" /> : null}
                    {accounts ? <UploadSlot blId={loaded.full.id} slot={`payment:${charge.id}`} label="Payment proof" /> : null}
                  </td>
                  <td>{charge.chargeClass}</td>
                  <td className="num">{charge.amount == null ? "—" : formatMoney(charge.amount, charge.currency as "KES" | "USD")}</td>
                  <td>{charge.status}</td>
                  <td>{accounts && charge.status !== "PAID" && charge.amount ? (
                    <form action="/api/forms" method="post">
                      <input type="hidden" name="_action" value="pay-charge" />
                      <input type="hidden" name="chargeId" value={charge.id} />
                      <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
                      <input name="paymentRef" placeholder="Ref" />
                      <button className="btn tiny" type="submit">Mark paid</button>
                    </form>
                  ) : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {accounts ? (
            <form className="form-grid" action={`/api/bls/${loaded.full.id}/charges`} method="post">
              <label className="field">Kind<input name="kind" placeholder="AGENCY" required /></label>
              <label className="field">Label<input name="label" required /></label>
              <label className="field">Class
                <select name="chargeClass"><option>FEE</option><option>DISBURSEMENT</option><option>TRIP_COST</option></select>
              </label>
              <label className="field">Amount<input name="amount" /></label>
              <label className="field">Currency<select name="currency"><option>KES</option><option>USD</option></select></label>
              <label className="field">Trip
                <select name="tripId"><option value="">—</option>{view.trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.destination}</option>)}</select>
              </label>
              <button className="btn" type="submit">Add charge</button>
            </form>
          ) : null}
          {view.profit ? (
            <div className="grid stats" id="money" style={{ marginTop: 12 }}>
              <div className="stat"><span>Billed</span><b>{formatMoney(view.profit.billed)}</b></div>
              <div className="stat"><span>Spent</span><b>{formatMoney(view.profit.spent)}</b></div>
              <div className="stat"><span>Profit</span><b>{formatMoney(view.profit.profit)}</b></div>
              <div className="stat"><span>Balance</span><b>{formatMoney(view.clientBalance || 0)}</b></div>
            </div>
          ) : null}
          {view.invoices?.length ? (
            <ul>{view.invoices.map((invoice) => <li key={invoice.number}>{invoice.number} · {invoice.status} · {formatMoney(invoice.total, invoice.currency as "KES" | "USD")} · due {formatMoney(invoice.balance, invoice.currency as "KES" | "USD")}</li>)}</ul>
          ) : null}
          {accounts ? (
            <div className="row">
              <form action="/api/forms" method="post">
                <input type="hidden" name="_action" value="invoice" />
                <input type="hidden" name="blId" value={loaded.full.id} />
                <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
                <button className="btn" type="submit">Issue invoice</button>
              </form>
              <form action="/api/forms" method="post" className="row">
                <input type="hidden" name="_action" value="deposit" />
                <input type="hidden" name="clientId" value={loaded.record.clientId} />
                <input type="hidden" name="blId" value={loaded.full.id} />
                <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
                <input name="amount" placeholder="Deposit" />
                <input name="reference" placeholder="Reference" />
                <select name="method"><option>BANK</option><option>MPESA</option></select>
                <button className="btn secondary" type="submit">Record deposit</button>
              </form>
            </div>
          ) : null}
        </section>
      ) : null}

      {view.facilitation ? (
        <section className="section" id="facilitation">
          <h2>Facilitation log</h2>
          <p className="muted">Internal. Absorbed entries are not shown to clients. They still count in the BL profit.</p>
          <table>
            <thead><tr><th>When</th><th>To</th><th>By</th><th>Stage</th><th className="num">Amount</th><th>Billed</th></tr></thead>
            <tbody>
              {view.facilitation.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDisplayDate(entry.paidAt)}</td>
                  <td>{entry.paidTo}</td>
                  <td>{entry.paidBy}</td>
                  <td>{entry.stage} · {entry.reason}{entry.pendingApproval ? " · awaiting approval" : ""}</td>
                  <td className="num">{formatMoney(entry.amount, entry.currency as "KES" | "USD")}</td>
                  <td>{entry.billedToClient ? entry.billLabel || "Yes" : "Absorbed"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {accounts ? (
            <form className="form-grid" action="/api/forms" method="post">
              <input type="hidden" name="_action" value="add-facilitation" />
              <input type="hidden" name="blId" value={loaded.full.id} />
              <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
              <label className="field">Amount<input name="amount" required /></label>
              <label className="field">Paid to
                <select name="paidTo">
                  {["KPA verification", "CFS", "KEBS", "Port police", "KRA", "Shipping line", "Other"].map((office) => <option key={office}>{office}</option>)}
                </select>
              </label>
              <label className="field">Paid by
                <select name="paidById">{refs.users.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
              </label>
              <label className="field">Stage<input name="stage" defaultValue="release" /></label>
              <label className="field">Reason<input name="reason" required /></label>
              <label className="field">Bill to client?
                <select name="billedToClient"><option value="no">Absorbed</option><option value="yes">Bill as PORT TIP</option></select>
              </label>
              <button className="btn" type="submit">Record facilitation</button>
            </form>
          ) : null}
          {accounts ? (
            <form className="row" action={`/api/bls/${loaded.full.id}/update`} method="post">
              <input type="hidden" name="noFacilitationRelease" value="yes" />
              <input type="hidden" name="noFacilitationLoading" value="yes" />
              <input type="hidden" name="facilitationDecision" value="ABSORBED" />
              <button className="btn secondary" type="submit">No facilitation — mark absorbed</button>
            </form>
          ) : null}
        </section>
      ) : null}

      <section className="section">
        <h2>Notes</h2>
        {view.notes.map((note) => <p key={note.id}><b>{note.by}</b> · {note.body}</p>)}
        <form className="row" action="/api/forms" method="post">
          <input type="hidden" name="_action" value="add-note" />
          <input type="hidden" name="blId" value={loaded.full.id} />
          <input type="hidden" name="_back" value={`/bls/${loaded.full.id}`} />
          <input name="body" placeholder="Note from the port or office" style={{ flex: 1 }} />
          <button className="btn" type="submit">Add note</button>
        </form>
        <p style={{ marginTop: 8 }}><Link href="/documents">Document vault</Link></p>
      </section>
    </>
  );
}

function SlotList({ files }: { files: { id: string; fileName: string; version: number; uploadedBy: string; uploadedAt: string; superseded: boolean; missingNote?: string | null }[] }) {
  if (!files.length) return null;
  return (
    <div className="slot">
      {files.map((file) => (
        <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
          {file.missingNote ? <span className="warn">{file.missingNote}</span> : <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>}
          <span>v{file.version} · {file.uploadedBy} · {formatNairobiStamp(file.uploadedAt)}</span>
        </div>
      ))}
    </div>
  );
}
