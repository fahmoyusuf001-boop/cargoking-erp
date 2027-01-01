import { redirect } from "next/navigation";

export default async function OldSparesTruckTyresPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/tyres/${id}`);
}
