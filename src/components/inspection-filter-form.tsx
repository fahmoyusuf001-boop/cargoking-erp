"use client";

import { SpareTruckSearch, type SpareTruckChoice } from "@/components/spare-truck-search";

export function InspectionFilterForm({
  trucks,
  truckId,
  day,
  damage,
  q,
}: {
  trucks: SpareTruckChoice[];
  truckId: string;
  day: string;
  damage: boolean;
  q: string;
}) {
  const initial = trucks.find((truck) => truck.id === truckId) || null;
  return (
    <form className="section spares-form" method="get">
      <SpareTruckSearch trucks={trucks} name="truck" required={false} allowEmpty initial={initial} emptyHint="Leave empty for all trucks" />
      <label className="field">Search
        <input name="q" defaultValue={q} placeholder="Driver, inspector, damaged item or note" />
      </label>
      <label className="field">Date
        <input name="day" type="date" defaultValue={day} />
      </label>
      <label className="spare-pending-check"><input type="checkbox" name="damage" value="1" defaultChecked={damage} /> Has damage</label>
      <button className="btn secondary spares-big" type="submit">Filter</button>
    </form>
  );
}
