import { adminRoute, readJson } from "@/lib/admin/api";
import { deleteUpload, uploadImages, type UploadInput } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = adminRoute(async (req) => uploadImages(((await readJson(req)).uploads ?? []) as UploadInput[]));

export const DELETE = adminRoute(async (req) => {
  const body = await readJson(req);
  return deleteUpload(String(body.path ?? ""), String(body.sha ?? ""));
});
