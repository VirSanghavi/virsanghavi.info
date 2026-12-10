import Link from "next/link";
import { isAdmin } from "@/lib/admin/auth";
import { listPosts, type PostSummary } from "@/lib/cms/content";
import { AdminLoadError } from "../_components/admin-error";
import { PostsList } from "../_components/posts-list";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ saved?: string; what?: string; notice?: string }> };

export default async function AdminPostsPage({ searchParams }: Props) {
  if (!(await isAdmin())) return null;
  const q = await searchParams;
  let posts: PostSummary[];
  try {
    posts = await listPosts();
  } catch (error) {
    return (
      <>
        <h1>Posts</h1>
        <AdminLoadError error={error} />
      </>
    );
  }
  const saved = typeof q.saved === "string" && /^[0-9a-f]{40}$/.test(q.saved) ? q.saved : null;
  return (
    <>
      <div className="admin-head">
        <h1>Posts</h1>
        <Link href="/admin/posts/new" className="cms-button">
          New post
        </Link>
      </div>
      <PostsList
        posts={posts}
        saved={saved ? { sha: saved, what: (q.what ?? "Saved").slice(0, 40) } : null}
        initialNotice={q.notice === "deleted-draft" ? "Draft deleted. It was private, so nothing on the site changed." : null}
      />
    </>
  );
}
