import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/admin/auth";
import { getPageDoc } from "@/lib/cms/content";
import { SITE_TOKENS } from "@/lib/pages";
import { site } from "@/lib/site";
import { AdminLoadError } from "../../_components/admin-error";
import { PageEditor } from "../../_components/page-editor";

export const dynamic = "force-dynamic";

export default async function EditPagePage({ params }: { params: Promise<{ slug: string }> }) {
  if (!(await isAdmin())) return null;
  const { slug } = await params;
  let doc;
  try {
    doc = await getPageDoc(slug);
  } catch (error) {
    return <AdminLoadError error={error} />;
  }
  if (!doc) notFound();
  const values = Object.fromEntries(SITE_TOKENS.map((k) => [k, String((site as Record<string, unknown>)[k])]));
  return <PageEditor initial={doc} tokens={values} />;
}
