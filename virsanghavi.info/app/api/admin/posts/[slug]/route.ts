import { adminRoute, readJson } from "@/lib/admin/api";
import { deletePost, getPostDoc, setPostStatus } from "@/lib/cms/content";
import { CmsError } from "@/lib/cms/github";
import type { PostStatus } from "@/lib/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ slug: string }> };

export const GET = adminRoute<Ctx>(async (_req, { params }) => {
  const doc = await getPostDoc((await params).slug);
  if (!doc) throw new CmsError(404, "No such post.");
  return { post: doc };
});

/** Quick status change from the posts list: publish, unpublish (draft) or archive. */
export const PATCH = adminRoute<Ctx>(async (req, { params }) => {
  const body = await readJson(req);
  return setPostStatus((await params).slug, String(body.sha ?? ""), body.status as PostStatus);
});

export const DELETE = adminRoute<Ctx>(async (req, { params }) => {
  const body = await readJson(req);
  return deletePost((await params).slug, String(body.sha ?? ""));
});
