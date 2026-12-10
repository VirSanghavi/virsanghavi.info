import { adminRoute, readJson } from "@/lib/admin/api";
import { saveSettings, type UploadInput } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = adminRoute(async (req) => {
  const body = await readJson(req);
  return saveSettings((body.settings ?? {}) as Record<string, unknown>, String(body.sha ?? ""), body.uploads as UploadInput[] | undefined);
});
