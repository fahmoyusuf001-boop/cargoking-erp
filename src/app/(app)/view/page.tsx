import { notFound } from "next/navigation";
import { ShareBar } from "@/components/share-bar";
import { safeViewSrc } from "@/lib/file-download";

export default async function ViewPage({ searchParams }: { searchParams: Promise<{ src?: string; name?: string }> }) {
  const query = await searchParams;
  const src = safeViewSrc(query.src || "");
  if (!src) notFound();
  const name = (query.name || "").replace(/[\\/]/g, "").slice(0, 120) || "document.pdf";
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Document</p>
          <h1>{name}</h1>
        </div>
      </div>
      <ShareBar src={src} name={name} />
      <iframe className="doc-frame" title={name} src={src} />
    </>
  );
}
