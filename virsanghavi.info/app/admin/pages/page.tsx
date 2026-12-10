import Link from "next/link";
import { isAdmin } from "@/lib/admin/auth";
import { prosePages } from "@/lib/pages";

export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function AdminPagesPage() {
  if (!(await isAdmin())) return null;
  return (
    <>
      <h1>Pages</h1>
      <p className="admin-lede">The site&apos;s standing pages. Posts live under Posts; your name, links and photos under Settings.</p>
      <ul className="cms-posts">
        {prosePages.map((p) => (
          <li key={p.slug} className="cms-post">
            <div className="cms-post-main">
              <Link href={`/admin/pages/${p.slug}`} className="cms-post-title">
                {p.title}
              </Link>
              <p className="cms-post-meta">
                {p.path} <span aria-hidden="true"> · </span> updated {dateFmt.format(new Date(`${p.updated}T00:00:00Z`))}
              </p>
            </div>
            <div className="cms-post-actions">
              <Link href={`/admin/pages/${p.slug}`} className="admin-link-btn">
                Edit
              </Link>
              <a href={p.path} target="_blank" rel="noopener noreferrer" className="admin-link-btn">
                View
              </a>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
