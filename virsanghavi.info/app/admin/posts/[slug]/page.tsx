import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { getPostDoc, listPosts } from "@/lib/cms/content";
import { AdminLoadError } from "../../_components/admin-error";
import { PostEditor } from "../../_components/post-editor";

export const dynamic = "force-dynamic";

export default async function EditPostPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!(await isAdmin())) return null;
  const { slug } = await params;
  let doc, posts;
  try {
    [doc, posts] = await Promise.all([getPostDoc(slug), listPosts()]);
  } catch (error) {
    return <AdminLoadError error={error} />;
  }
  if (!doc) notFound();
  const { extra: _extra, ...editable } = doc;
  void _extra;
  return <PostEditor initial={editable} takenSlugs={posts.map((p) => p.slug)} today={new Date().toISOString().slice(0, 10)} />;
}
