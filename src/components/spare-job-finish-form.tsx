"use client";

import { useMemo, useState } from "react";
import {
  SPARE_JOB_INSPECTION_GUIDE,
  spareJobInspectionIssue,
  spareJobServiceRaisedLabel,
  spareServiceFormIssue,
  spareServiceSince,
} from "@/lib/spares-jobs";
import { SubmitButton } from "@/components/submit-button";

export function SpareJobFinishForm({
  jobCardId,
  back,
  report,
  serviceDue,
  odometerKm,
  engineHours,
  confirmedBy,
  defaultConfirmedBy,
  names,
  lastKm,
  lastEngineHours,
  serviceJobCardId,
  serviceJobNumber,
  lastServiceDate,
  lastServiceOdometerKm,
  serviceNote,
  prefillServiceDate,
  prefillServiceKm,
  today,
  requireLastServiceKm,
  jobType,
  hasDashboardPhoto,
}: {
  jobCardId: string;
  back: string;
  report: string;
  serviceDue: boolean | null;
  odometerKm: number | null;
  engineHours: number | null;
  confirmedBy: string;
  defaultConfirmedBy: string;
  names: string[];
  lastKm: number | null;
  lastEngineHours: number | null;
  serviceJobCardId: string | null;
  serviceJobNumber: string;
  lastServiceDate: string;
  lastServiceOdometerKm: number | null;
  serviceNote: string;
  prefillServiceDate: string;
  prefillServiceKm: number | null;
  today: string;
  requireLastServiceKm: boolean;
  jobType: string;
  hasDashboardPhoto: boolean;
}) {
  const [text, setText] = useState(report);
  const [due, setDue] = useState<"yes" | "no" | "">(serviceDue === true ? "yes" : serviceDue === false ? "no" : "");
  const [who, setWho] = useState(confirmedBy || defaultConfirmedBy);
  const [query, setQuery] = useState(confirmedBy || defaultConfirmedBy);
  const [serviceDate, setServiceDate] = useState(lastServiceDate || prefillServiceDate);
  const [lastServiceKm, setLastServiceKm] = useState(lastServiceOdometerKm != null ? String(lastServiceOdometerKm) : prefillServiceKm != null ? String(prefillServiceKm) : "");
  const [currentKm, setCurrentKm] = useState(odometerKm ? String(odometerKm) : "");
  const [hours, setHours] = useState(engineHours != null ? String(engineHours) : "");
  const [note, setNote] = useState(serviceNote);
  const [photoReady, setPhotoReady] = useState(hasDashboardPhoto);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return names.filter((name) => !needle || name.toLowerCase().includes(needle)).slice(0, 8);
  }, [names, query]);
  const raised = Boolean(serviceJobCardId && serviceJobNumber);
  const lastKmNumber = lastServiceKm.trim() ? Math.round(Number(lastServiceKm) || 0) : null;
  const currentKmNumber = Math.round(Number(currentKm) || 0);
  const since = spareServiceSince({
    currentKm: currentKmNumber,
    lastServiceKm: lastKmNumber,
    lastServiceDate: serviceDate,
    today,
  });
  const formIssue = spareServiceFormIssue({
    lastServiceDate: serviceDate,
    lastServiceKm: lastKmNumber,
    currentKm: currentKmNumber,
    lastRecordedKm: lastKm,
    today,
  });
  const canOpen = !spareJobInspectionIssue(text) && !formIssue && photoReady;
  const serviceOdoIssue = spareServiceFormIssue({
    lastServiceDate: today,
    lastServiceKm: null,
    currentKm: currentKmNumber,
    lastRecordedKm: lastKm,
    today,
  });
  const canFinishService = !spareJobInspectionIssue(text) && !serviceOdoIssue && photoReady;

  async function compressDashboard(file: File, input: HTMLInputElement) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
      if (!blob) throw new Error("no blob");
      const compressed = new File([blob], "dashboard.jpg", { type: "image/jpeg" });
      const transfer = new DataTransfer();
      transfer.items.add(compressed);
      input.files = transfer.files;
      setPhotoReady(true);
    } catch {
      setPhotoReady(file.size > 0 && file.size <= 2_000_000);
    }
  }

  return (
    <div className="spares-form">
      <p className="spare-finish-guide">{SPARE_JOB_INSPECTION_GUIDE}</p>
      <label className="field">Inspection report
        <textarea name="inspectionReportPreview" required minLength={20} rows={4} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      {jobType === "SERVICE" ? (
        <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="finish" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={jobCardId} />
          <input type="hidden" name="inspectionReport" value={text} />
          <label className="field">Odometer at service (km)
            <input name="odometerKm" inputMode="numeric" required value={currentKm} onChange={(event) => setCurrentKm(event.target.value)} />
          </label>
          {serviceOdoIssue ? <p className="flash bad">{serviceOdoIssue}</p> : null}
          <label className="field">Dashboard photo showing the mileage
            <input
              className="spare-job-camera"
              name="dashboardPhoto"
              type="file"
              accept="image/*"
              required={!hasDashboardPhoto}
              onChange={(event) => {
                const file = event.target.files?.[0];
                setPhotoReady(hasDashboardPhoto);
                if (file) void compressDashboard(file, event.target);
              }}
            />
          </label>
          <p className="muted">{hasDashboardPhoto ? "A dashboard photo is already on this card. You can replace it." : "Required. Use the camera or upload a photo. It is compressed on the phone."}</p>
          <SubmitButton className="btn spares-big" disabled={!canFinishService}>Finish job</SubmitButton>
        </form>
      ) : null}

      {jobType === "SERVICE" ? null : <p className="spare-tyre-question">Is service due?</p>}
      {jobType === "SERVICE" ? null : (
      <div className="spare-tyre-yesno">
        <button className={`btn spares-big ${due === "yes" ? "" : "secondary"}`} type="button" onClick={() => setDue("yes")}>YES</button>
        <button className={`btn spares-big ${due === "no" ? "" : "secondary"}`} type="button" onClick={() => setDue("no")}>NO</button>
      </div>
      )}

      {due === "yes" ? (
        <form className="spares-form" action="/api/spares/jobs" method="post" encType="multipart/form-data">
          <input type="hidden" name="action" value="open-oil-change" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={jobCardId} />
          <input type="hidden" name="inspectionReport" value={text} />
          <label className="field">When was the last service done?
            <input name="lastServiceDate" type="date" required max={today} value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} />
          </label>
          <label className="field">Last service odometer (km)
            <input name="lastServiceOdometerKm" inputMode="numeric" value={lastServiceKm} onChange={(event) => setLastServiceKm(event.target.value)} placeholder="Optional" />
          </label>
          <label className="field">Current odometer (dashboard mileage)
            <input name="odometerKm" inputMode="numeric" required value={currentKm} onChange={(event) => setCurrentKm(event.target.value)} placeholder={lastKm ? `Last reading ${lastKm.toLocaleString("en-KE")} km` : "Dashboard km"} />
          </label>
          <p>Km since last service: {since.km == null ? "—" : since.km.toLocaleString("en-KE")}</p>
          <p>Days since last service: {since.days == null ? "—" : since.days.toLocaleString("en-KE")}</p>
          <label className="field">Engine hours
            <input name="engineHours" inputMode="numeric" value={hours} onChange={(event) => setHours(event.target.value)} placeholder={lastEngineHours != null ? `Last reading ${lastEngineHours.toLocaleString("en-KE")}` : "Optional"} />
          </label>
          <label className="field">Dashboard photo showing the mileage
            <input
              className="spare-job-camera"
              name="dashboardPhoto"
              type="file"
              accept="image/*"
              required
              onChange={(event) => {
                const file = event.target.files?.[0];
                setPhotoReady(false);
                if (file) void compressDashboard(file, event.target);
              }}
            />
          </label>
          <p className="muted">Required. Use the camera or upload a photo. It is compressed on the phone.</p>
          <label className="field">Note for the service
            <input name="serviceNote" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional" />
          </label>
          {formIssue ? <p className="flash bad">{formIssue}</p> : null}
          {raised ? (
            <p className="flash good"><a href={`/spares/jobs/${serviceJobCardId}`}>{spareJobServiceRaisedLabel(serviceJobNumber)}</a></p>
          ) : (
            <SubmitButton className="btn spares-big" disabled={!canOpen}>Open Oil Change job card</SubmitButton>
          )}
        </form>
      ) : null}

      {due === "yes" && raised ? (
        <form className="spares-form" action="/api/spares/jobs" method="post">
          <input type="hidden" name="action" value="finish" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={jobCardId} />
          <input type="hidden" name="inspectionReport" value={text} />
          <input type="hidden" name="serviceDue" value="yes" />
          <SubmitButton className="btn spares-big">Finish job</SubmitButton>
        </form>
      ) : null}

      {due === "no" ? (
        <form className="spares-form" action="/api/spares/jobs" method="post">
          <input type="hidden" name="action" value="finish" />
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="jobCardId" value={jobCardId} />
          <input type="hidden" name="inspectionReport" value={text} />
          <input type="hidden" name="serviceDue" value="no" />
          <input type="hidden" name="confirmedBy" value={who} />
          <label className="field">When was the last service done?
            <input name="lastServiceDate" type="date" required max={today} value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} />
          </label>
          <label className="field">Mileage reading at that service (km)
            <input
              name="lastServiceOdometerKm"
              inputMode="numeric"
              required={requireLastServiceKm}
              value={lastServiceKm}
              onChange={(event) => setLastServiceKm(event.target.value)}
              placeholder={requireLastServiceKm ? "Required" : "Optional"}
            />
          </label>
          <label className="field">Confirmed by
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setWho(event.target.value);
              }}
              placeholder="Type a name"
              autoComplete="off"
              required
            />
          </label>
          {matches.length ? (
            <div className="spare-search-drop">
              {matches.map((name) => (
                <button
                  key={name}
                  className="spare-search-hit"
                  type="button"
                  onClick={() => {
                    setQuery(name);
                    setWho(name);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          ) : null}
          <div className="spare-job-sticky"><SubmitButton className="btn spares-big">Finish job</SubmitButton></div>
        </form>
      ) : null}
    </div>
  );
}
