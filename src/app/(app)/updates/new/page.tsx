import Link from "next/link";
import { redirect } from "next/navigation";
import { FileForm } from "@/components/file-form";
import { can, canEditUpdates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export default async function NewUpdatePage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/updates");
  if (!canEditUpdates(user)) redirect("/updates");
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Updates</p>
          <h1>Record a file</h1>
        </div>
        <Link className="btn secondary" href="/updates">Back</Link>
      </div>
      <FileForm mode="create" />
    </>
  );
}
