import { isAdmin } from "@/lib/admin/auth";
import { listUploads } from "@/lib/cms/content";
import { AdminLoadError } from "../_components/admin-error";
import { FilesManager } from "../_components/files-manager";

export const dynamic = "force-dynamic";

export default async function AdminFilesPage() {
  if (!(await isAdmin())) return null;
  try {
    return <FilesManager initial={await listUploads()} />;
  } catch (error) {
    return (
      <>
        <h1>Images</h1>
        <AdminLoadError error={error} />
      </>
    );
  }
}
