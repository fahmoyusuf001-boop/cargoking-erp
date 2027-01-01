"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { filenameFromDisposition } from "@/lib/file-download";
import { guaranteeShareFileName } from "@/lib/guarantee-share";

export function GuaranteeCopyActions({
  blId,
  consignee,
  blNumber,
  guaranteeNumber,
}: {
  blId: string;
  consignee: string;
  blNumber: string;
  guaranteeNumber: string;
}) {
  const router = useRouter();
  const [truck, setTruck] = useState("");
  const [message, setMessage] = useState("");
  const [sharing, setSharing] = useState(false);

  function href(share: boolean) {
    const params = new URLSearchParams({ bl: blId, truck: truck.trim() });
    if (share) params.set("share", "1");
    return `/api/empty/guarantee?${params.toString()}`;
  }

  async function sharePdf() {
    setMessage("");
    if (!truck.trim()) {
      setMessage("Enter the truck that is collecting the guarantee");
      return;
    }
    setSharing(true);
    try {
      const response = await fetch(href(true), { credentials: "same-origin" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        setMessage(body.error || "Could not prepare the guarantee PDF.");
        return;
      }
      const blob = await response.blob();
      const fileName = filenameFromDisposition(
        response.headers.get("content-disposition"),
        guaranteeShareFileName({ consignee, blNumber, guaranteeNumber, truckPlate: truck }),
      );
      const file = new File([blob], fileName, { type: blob.type || "application/pdf" });
      const withFile = { files: [file], title: fileName };
      if (typeof navigator.share === "function" && navigator.canShare?.(withFile)) {
        await navigator.share(withFile);
        router.refresh();
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(link.href);
      router.refresh();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage("Could not share the guarantee PDF.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <form action="/api/empty/guarantee" method="get" className="row" target="_blank">
      <input type="hidden" name="bl" value={blId} />
      <label className="field">Truck collecting the copy<input name="truck" required value={truck} onChange={(event) => setTruck(event.target.value)} /></label>
      <button className="btn secondary" type="submit">Download / print guarantee</button>
      <button className="btn" type="button" onClick={sharePdf} disabled={sharing}>Share PDF</button>
      {message ? <p className="flash bad">{message}</p> : null}
    </form>
  );
}
