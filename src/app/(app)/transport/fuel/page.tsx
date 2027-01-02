import { redirect } from "next/navigation";
import { FuelRecords } from "@/components/fuel-records";
import { TransportTabs } from "@/components/transport-tabs";
import { canCreateFuelRecord, canManageFuelRecords, canRegisterFuelTruck, canSeeFuelProfit, canSeeFuelRecords, isFuelOnlyUser } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { fuelDeskData } from "@/server/fuel-store";

export default async function FuelRecordsPage() {
  const user = (await getCurrentUser())!;
  if (!canSeeFuelRecords(user)) redirect("/");
  const data = await fuelDeskData(user);
  const fuelOnly = isFuelOnlyUser(user);
  return (
    <>
      <TransportTabs active="fuel" fuelOnly={fuelOnly} />
      <FuelRecords
        records={data.records}
        companies={data.companies}
        companyRates={data.companyRates}
        discounts={data.discounts}
        discountReviewNeeded={data.discountReviewNeeded}
        discountReviewLocked={data.discountReviewLocked}
        trucks={data.trucks}
        approvers={data.approvers}
        canRegister={canRegisterFuelTruck(user)}
        price={data.price}
        priceActive={data.priceActive}
        cycleStart={data.cycleStart}
        givenBy={user.name}
        canCreate={canCreateFuelRecord(user)}
        canManage={canManageFuelRecords(user)}
        canSeeProfit={canSeeFuelProfit(user)}
        fuelOnly={fuelOnly}
      />
    </>
  );
}
