import { Tabs } from "@/components/tabs";

export function TransportTabs({ active, alerts }: { active: "register" | "trip" | "rates" | "month" | "paid" | "alerts"; alerts: number }) {
  return (
    <Tabs tabs={[
      { href: "/transport", label: "Register new truck", active: active === "register" },
      { href: "/transport/trip", label: "Record trip", active: active === "trip" },
      { href: "/transport/rates", label: "Current Rates", active: active === "rates" },
      { href: "/transport/month", label: "Monthly trips", active: active === "month" },
      { href: "/transport/paid", label: "Paid trips", active: active === "paid" },
      { href: "/transport/alerts", label: "Alerts", count: alerts, active: active === "alerts" },
    ]} />
  );
}
