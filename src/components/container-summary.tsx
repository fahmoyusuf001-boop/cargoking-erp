import { containerSummaryParts, splitContainerWeightLabel } from "@/lib/field-loading";

function ContainerItem({ label }: { label: string }) {
  const item = splitContainerWeightLabel(label);
  return (
    <span className="container-item">
      {item.number}
      {item.weight ? <span className="container-weight">{item.weight}</span> : null}
    </span>
  );
}

export function ContainerSummaryText({ text }: { text: string }) {
  const parts = containerSummaryParts(text);
  if (!parts) return <ContainerItem label={text} />;
  return (
    <span className="container-summary">
      {parts.prefix}
      {parts.items.map((item, index) => (
        <span key={`${item.number}-${index}`}>
          {index ? ", " : null}
          <ContainerItem label={`${item.number}${item.weight || ""}`} />
        </span>
      ))}
    </span>
  );
}
