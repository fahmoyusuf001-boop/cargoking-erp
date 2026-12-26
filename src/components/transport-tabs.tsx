import { Tabs } from "@/components/tabs";
import { transportAlerts } from "@/server/transport-store";
import { trucksToRegister } from "@/server/field-check";
import { delayedTruckCount } from "@/server/truck-performance-store";
import { unrecordedTripCount } from "@/server/transport-store";

export async function TransportTabs({ active, fuelOnly = false }: { active: "register" | "trip" | "unrecorded" | "rates" | "month" | "paid" | "field" | "alerts" | "performance" | "fuel"; fuelOnly?: boolean }) {
  if (fuelOnly) {
    return <Tabs tabs={[{ href: "/transport/fuel", label: "FUEL RECORDS", active: true }]} />;
  }
  const [alerts, trucks, delayed, unrecorded] = await Promise.all([transportAlerts(), trucksToRegister(), delayedTruckCount(), unrecordedTripCount()]);
  const open = alerts.filter((alert) => alert.status === "OPEN").length;
  return (
    <Tabs tabs={[
      { href: "/transport", label: "Register new truck", active: active === "register" },
      { href: "/transport/trip", label: "Record trip", active: active === "trip" },
      { href: "/transport/unrecorded", label: "Unrecorded trips", count: unrecorded, active: active === "unrecorded" },
      { href: "/transport/rates", label: "Current Rates", active: active === "rates" },
      { href: "/transport/month", label: "Monthly trips", active: active === "month" },
      { href: "/transport/paid", label: "Paid trips", active: active === "paid" },
      { href: "/transport/performance", label: "Truck Performance", count: delayed, active: active === "performance" },
      { href: "/transport/field-loading", label: "Field Loading Check", count: trucks.length || undefined, active: active === "field" },
      { href: "/transport/alerts", label: "Alerts", count: open, active: active === "alerts" },
      { href: "/transport/fuel", label: "FUEL RECORDS", active: active === "fuel" },
    ]} />
  );
}
