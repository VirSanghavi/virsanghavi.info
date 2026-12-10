import { adminRoute } from "@/lib/admin/api";
import { CmsError, deployState, requireConfig } from "@/lib/cms/github";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Where a saved commit is: building, live, or failed. Polled by the editor after a save. */
export const GET = adminRoute(async (req) => {
  const sha = new URL(req.url).searchParams.get("sha") ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new CmsError(400, "Unknown commit.");
  const state = await deployState(requireConfig(), sha);
  const live = process.env.VERCEL_GIT_COMMIT_SHA ?? null;
  return { ...state, live: live === sha ? true : state.state === "ready" };
});
