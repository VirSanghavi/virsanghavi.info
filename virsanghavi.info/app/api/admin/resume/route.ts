import { adminRoute, readJson } from "@/lib/admin/api";
import { uploadResume } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const PUT = adminRoute(async (req) => {
  const body = await readJson(req);
  return uploadResume(String(body.dataBase64 ?? ""), body.sha === null ? null : String(body.sha ?? ""));
});
