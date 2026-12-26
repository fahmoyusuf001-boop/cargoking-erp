import { Tabs } from "@/components/tabs";

export function AccountsNav({ active, counts }: { active: "approval" | "approved" | "processed" | "statements" | "deposits" | "corrections"; counts?: Partial<Record<"approval" | "approved" | "processed" | "statements" | "deposits" | "corrections", number>> }) {
  const tabs = [
    { key: "approval" as const, href: "/accounting?tab=approval", label: "Pending Approvals" },
    { key: "approved" as const, href: "/accounting/shipping-due", label: "Approved for Payment" },
    { key: "processed" as const, href: "/accounting/shipping-due?view=processed", label: "Processed Payments" },
    { key: "corrections" as const, href: "/accounting/corrections", label: "Corrections" },
    { key: "statements" as const, href: "/accounting?tab=statements", label: "Statements" },
    { key: "deposits" as const, href: "/accounting?tab=deposits", label: "Container deposits paid" },
  ];
  return <Tabs tabs={tabs.map((tab) => ({ href: tab.href, label: tab.label, count: counts?.[tab.key], active: tab.key === active }))} />;
}
