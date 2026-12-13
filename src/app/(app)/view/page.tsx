import { notFound } from "next/navigation";
import { DocumentViewer } from "@/components/share-bar";
import { safeViewSrc } from "@/lib/file-download";

export default async function ViewPage({ searchParams }: { searchParams: Promise<{ src?: string; name?: string }> }) {
  const query = await searchParams;
  const src = safeViewSrc(query.src || "");
  if (!src) notFound();
  const name = (query.name || "").replace(/[\\/]/g, "").slice(0, 160);
  return <DocumentViewer src={src} fallbackName={name || "Document"} />;
}
