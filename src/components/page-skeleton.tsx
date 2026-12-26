export function PageSkeleton() {
  return (
    <div className="section" aria-busy="true" aria-label="Loading">
      <div className="skeleton title" />
      <div className="skeleton line" />
      <div className="skeleton line short" />
      <div className="skeleton block" />
    </div>
  );
}
