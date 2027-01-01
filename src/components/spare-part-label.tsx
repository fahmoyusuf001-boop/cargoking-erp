export function SparePartLabel({ name, code }: { name: string; code: string }) {
  return (
    <span className="spare-part-label">
      <span>{name}</span>
      <span>{code}</span>
    </span>
  );
}
