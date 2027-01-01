"use client";

import { SpareTruckSearch, type SpareTruckChoice } from "@/components/spare-truck-search";

export function TyreTruckPick({ trucks }: { trucks: SpareTruckChoice[] }) {
  return (
    <form className="section spares-form" method="get" action="/spares/tyres">
      <SpareTruckSearch
        trucks={trucks}
        required
        onPick={(truck) => {
          if (truck) window.location.href = `/spares/tyres/${truck.id}`;
        }}
      />
    </form>
  );
}
