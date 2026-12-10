import { adminRoute, readJson } from "@/lib/admin/api";
import { savePage, type UploadInput } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ slug: string }> };

export const PUT = adminRoute<Ctx>(async (req, { params }) => {
  const body = await readJson(req);
  return savePage((await params).slug, body, String(body.sha ?? ""), body.uploads as UploadInput[] | undefined);
});
