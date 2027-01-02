export const STAGES: { key: string; label: string }[] = [
  { key: "DOCUMENTS", label: "1. Documents received" },
  { key: "PRE_ARRIVAL", label: "2. Pre-arrival" },
  { key: "ARRIVAL", label: "3. Arrival / discharge" },
  { key: "ENTRY_RELEASE", label: "4. Entry and release" },
  { key: "DO_PICKUP", label: "5. DO and pickup" },
  { key: "TRANSPORT", label: "6. Loading and transport" },
  { key: "EMPTY_RETURN", label: "7. Empty return" },
  { key: "INVOICING", label: "8. Invoicing" },
  { key: "CLOSURE", label: "9. File closure" },
];

export function stageLabel(key: string): string {
  return STAGES.find((stage) => stage.key === key)?.label ?? key;
}
