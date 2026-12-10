import { isAdmin } from "@/lib/admin/auth";
import { listPosts } from "@/lib/cms/content";
import { AdminLoadError } from "../../_components/admin-error";
import { PostEditor } from "../../_components/post-editor";

export const dynamic = "force-dynamic";

export default async function NewPostPage() {
  if (!(await isAdmin())) return null;
  try {
    const posts = await listPosts();
    return <PostEditor initial={null} takenSlugs={posts.map((p) => p.slug)} today={new Date().toISOString().slice(0, 10)} />;
  } catch (error) {
    return <AdminLoadError error={error} />;
  }
}
