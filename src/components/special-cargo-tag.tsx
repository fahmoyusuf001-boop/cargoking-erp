export function SpecialCargoTag({ label }: { label?: string | null }) {
  if (!label) return null;
  const tone = label === "DG" ? "red" : label === "OPEN TOP" ? "amber" : "ink";
  return <span className={`pill ${tone} special-cargo-tag`}>{label}</span>;
}
