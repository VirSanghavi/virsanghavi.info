import { isAdmin } from "@/lib/admin/auth";
import { SETTINGS_FIELDS, getResumeInfo, getSettings, listSiteImages } from "@/lib/cms/content";
import { AdminLoadError } from "../_components/admin-error";
import { SettingsForm } from "../_components/settings-form";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  if (!(await isAdmin())) return null;
  try {
    const [{ settings, sha }, images, resume] = await Promise.all([getSettings(), listSiteImages(), getResumeInfo()]);
    return (
      <SettingsForm
        initial={settings as unknown as Record<string, string>}
        sha={sha}
        fields={SETTINGS_FIELDS.map(({ key, label, max, kind }) => ({ key, label, max, kind: kind ?? null }))}
        images={images}
        resume={resume}
      />
    );
  } catch (error) {
    return (
      <>
        <h1>Settings</h1>
        <AdminLoadError error={error} />
      </>
    );
  }
}
