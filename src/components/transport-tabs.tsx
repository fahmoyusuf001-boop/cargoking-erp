import { Tabs } from "@/components/tabs";
import { isSuperAdmin } from "@/lib/account-guards";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { transportAlerts } from "@/server/transport-store";
import { trucksToRegister } from "@/server/field-check";
import { delayedTruckCount } from "@/server/truck-performance-store";
import { unrecordedTripCount } from "@/server/transport-store";
import { truckCleanupCount } from "@/server/truck-cleanup";

export async function TransportTabs({ active, fuelOnly = false }: { active: "register" | "trip" | "unrecorded" | "rates" | "unpaid" | "month" | "paid" | "field" | "alerts" | "performance" | "fuel" | "cleanup"; fuelOnly?: boolean }) {
  if (fuelOnly) {
    return <Tabs tabs={[{ href: "/transport/fuel", label: "FUEL RECORDS", active: true }]} />;
  }
  const user = await getCurrentUser();
  const admin = Boolean(user && (isAdmin(user) || isSuperAdmin(user)));
  const [alerts, trucks, delayed, unrecorded, cleanup] = await Promise.all([
    transportAlerts(),
    trucksToRegister(),
    delayedTruckCount(),
    unrecordedTripCount(),
    admin ? truckCleanupCount() : Promise.resolve(0),
  ]);
  const open = alerts.filter((alert) => alert.status === "OPEN").length;
  return (
    <Tabs tabs={[
      { href: "/transport", label: "Register new truck", active: active === "register" },
      { href: "/transport/trip", label: "Record trip", active: active === "trip" },
      { href: "/transport/unrecorded", label: "Unrecorded trips", count: unrecorded, active: active === "unrecorded" },
      { href: "/transport/rates", label: "Current Rates", active: active === "rates" },
      { href: "/transport/unpaid", label: "Unpaid trips", active: active === "unpaid" },
      { href: "/transport/month", label: "Monthly trips", active: active === "month" },
      { href: "/transport/paid", label: "Paid trips", active: active === "paid" },
      { href: "/transport/performance", label: "Truck Performance", count: delayed, active: active === "performance" },
      { href: "/transport/field-loading", label: "Field Loading Check", count: trucks.length || undefined, active: active === "field" },
      { href: "/transport/alerts", label: "Alerts", count: open, active: active === "alerts" },
      { href: "/transport/fuel", label: "FUEL RECORDS", active: active === "fuel" },
      ...(admin ? [{ href: "/transport/cleanup", label: `Needs Cleanup (${cleanup})`, count: cleanup, active: active === "cleanup" }] : []),
    ]} />
  );
}
