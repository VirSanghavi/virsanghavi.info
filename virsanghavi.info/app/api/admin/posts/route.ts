import { adminRoute, readJson } from "@/lib/admin/api";
import { listPosts, savePost, type SavePostInput } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = adminRoute(async () => ({ posts: await listPosts() }));

/** Create or update a post (and any images pasted into it) as one commit. */
export const POST = adminRoute(async (request) => savePost((await readJson(request)) as unknown as SavePostInput));
