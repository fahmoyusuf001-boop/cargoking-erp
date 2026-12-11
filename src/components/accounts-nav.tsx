import { Tabs } from "@/components/tabs";

export function AccountsNav({ active, counts }: { active: "approval" | "approved" | "processed" | "statements"; counts?: Partial<Record<"approval" | "approved" | "processed" | "statements", number>> }) {
  const tabs = [
    { key: "approval" as const, href: "/accounting?tab=approval", label: "Pending Approvals" },
    { key: "approved" as const, href: "/accounting/shipping-due", label: "Approved for Payment" },
    { key: "processed" as const, href: "/accounting/shipping-due?view=processed", label: "Processed Payments" },
    { key: "statements" as const, href: "/accounting?tab=statements", label: "Statements" },
  ];
  return <Tabs tabs={tabs.map((tab) => ({ href: tab.href, label: tab.label, count: counts?.[tab.key], active: tab.key === active }))} />;
}
