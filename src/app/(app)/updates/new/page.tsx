import { redirect } from "next/navigation";
import { FileForm } from "@/components/file-form";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export default async function NewUpdatePage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/updates");
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Updates</p>
          <h1>Record a file</h1>
        </div>
      </div>
      <FileForm mode="create" />
    </>
  );
}
