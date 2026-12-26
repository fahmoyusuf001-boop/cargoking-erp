import { isOtherTruck } from "@/lib/field-loading";

export function TruckRecord({ plate, ownerName, source, truckId }: { plate: string; ownerName?: string | null; source?: string | null; truckId?: string | null }) {
  const shown = (plate || "").trim();
  if (!shown) return <>—</>;
  if (!isOtherTruck({ source, truckId, ownerName })) return <>{shown}</>;
  const owner = (ownerName || "").trim();
  return (
    <span>
      {shown} <span className="pill amber">Other truck</span>
      {owner ? <> · {owner}</> : null}
    </span>
  );
}
